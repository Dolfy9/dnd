"""Montelien – FastAPI backend.

Lokálně: uvicorn app.main:app --port 8001 --reload  (z app/backend)
Produkce: v Dockeru na :8000, frontend build se servíruje z app/static.
"""
import asyncio
import contextlib
import hashlib
import logging
import mimetypes
import re
from pathlib import Path

from fastapi import Depends, FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers

from . import config, db, seed, security, watchers
from .api import routers
from .ws import hub

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("montelien")

STATIC = Path(__file__).resolve().parent / "static"

# ID aktuálního frontend buildu — klient si pozná zastaralé JS a nabídne reload.
_build = {"id": "dev", "mtime": -1.0}


def build_id() -> str:
    idx = STATIC / "index.html"
    try:
        mt = idx.stat().st_mtime
    except OSError:
        return "dev"
    if mt != _build["mtime"]:
        m = re.search(r'/assets/(index-[^"/]+\.js)', idx.read_text(encoding="utf-8"))
        _build["id"] = m.group(1) if m else hashlib.sha1(idx.read_bytes()).hexdigest()[:12]
        _build["mtime"] = mt
    return _build["id"]


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    build_id()
    seed.run()
    loop = asyncio.get_running_loop()
    watchers.start(loop)
    yield
    watchers.stop()


app = FastAPI(title="Montelien", lifespan=lifespan)


class BuildHeaderMiddleware:
    """Přidá X-Montelien-Build k /api/* odpovědím a po každém HTTP požadavku uvolní
    zanechanou transakci na sdíleném spojení event-loop vlákna (jinak by trvale
    blokovala zápisy: database is locked). Čisté ASGI – nemění tělo ani Content-Length."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        api = scope["path"].startswith("/api/")

        async def send_with_header(message):
            if api and message["type"] == "http.response.start":
                message.setdefault("headers", []).append((b"x-montelien-build", build_id().encode()))
            await send(message)

        try:
            await self.app(scope, receive, send_with_header)
        finally:
            try:
                db.connect().rollback()
            except Exception:
                pass


class AtlasGZipMiddleware(GZipMiddleware):
    _weight = re.compile(r"q\s*=\s*(0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)", re.IGNORECASE)

    @classmethod
    def _accepts_gzip(cls, values: list[str]) -> bool:
        weights: dict[str, float] = {}
        for value in values:
            for entry in value.split(","):
                coding, separator, params = entry.partition(";")
                coding = coding.strip().lower()
                if coding not in {"gzip", "*"}:
                    continue
                match = cls._weight.fullmatch(params.strip()) if separator else None
                weight = float(match[1]) if match else (0.0 if separator else 1.0)
                weights[coding] = max(weights.get(coding, 0.0), weight)
        return weights.get("gzip", weights.get("*", 0.0)) > 0

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"] == "/api/map/data":
            values = Headers(scope=scope).getlist("accept-encoding")
            encoding = b"gzip" if self._accepts_gzip(values) else b"identity"
            headers = [(name, value) for name, value in scope["headers"] if name != b"accept-encoding"]
            await super().__call__({**scope, "headers": [*headers, (b"accept-encoding", encoding)]}, receive, send)
        else:
            await self.app(scope, receive, send)


app.add_middleware(AtlasGZipMiddleware, minimum_size=1024, compresslevel=4)
app.add_middleware(BuildHeaderMiddleware)
for r in routers:
    app.include_router(r)


@app.websocket("/api/ws")
async def websocket(ws: WebSocket):
    u = security.get_user(ws.cookies.get(config.COOKIE_NAME))
    if not u:
        await ws.close(code=4401)
        return
    await ws.accept()
    editor = security.can_edit(u)
    con = db.connect()
    try:
        while True:
            msg = await ws.receive_json()
            if msg.get("op") == "cam":
                # předání kamery PJ → promítané obrazovky (jen editor)
                if editor:
                    from .api import display as _display
                    await _display.handle_camera(battle=msg.get("battle", ""),
                                                 map_=msg.get("map", ""),
                                                 rect=msg.get("rect") or {})
                continue
            if msg.get("op") not in ("sub", "unsub"):
                continue
            ch = str(msg.get("channel", ""))[:100]
            allowed = True
            if ch == "repo":
                allowed = editor
            elif ch.startswith("battle:"):
                bid = ch.split(":", 1)[1]
                row = con.execute("SELECT shared FROM battles WHERE id=?", (bid,)).fetchone()
                allowed = editor or bool(row and row["shared"])
            elif ch.startswith("display:"):
                allowed = True
            if not allowed:
                await ws.send_json({"channel": ch, "event": "denied"})
                continue
            if msg["op"] == "sub":
                await hub.subscribe(ws, ch, editor=editor,
                                    preview=bool(msg.get("preview")))
                if ch.startswith("basic-map:"):
                    await ws.send_json({"channel": ch, "event": "subscribed"})
            else:
                await hub.unsubscribe(ws, ch)
    except WebSocketDisconnect:
        pass
    finally:
        await hub.disconnect(ws)


# --- statika z repa (obrázky, média) – jen čtení, pouze přípony médií ---
MEDIA_EXT = {".webp", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".json", ".pdf",
             ".mp3", ".ogg", ".woff2", ".woff", ".ttf", ".otf", ".js", ".css"}


@app.get("/repo/{path:path}")
async def repo_file(path: str, u: dict | None = Depends(security.optional)):
    p = (config.ROOT / path).resolve()
    # přílohy entit se servírují jen přes autentizované /api/media/prilohy
    if "prilohy" in p.parts or p in {config.DATA_DIR / "tcoe.pdf", config.DATA_DIR / "tcoe.json"}:
        return JSONResponse({"chyba": "nenalezeno"}, 404)
    if config.ROOT not in p.parents or not p.is_file() or p.suffix.lower() not in MEDIA_EXT:
        return JSONResponse({"chyba": "nenalezeno"}, 404)
    maps = config.ROOT / "11_Mapy"
    manifests = {maps / "bojove/assets/assety.json", maps / "bojove/textury/textury.json"}
    coordinates = p == maps / "mista.json" and security.can_edit(u)
    if p.suffix.lower() == ".json" and maps in p.parents and p not in manifests and not coordinates:
        return JSONResponse({"chyba": "nenalezeno"}, 404)
    headers = {"Cache-Control": "private, no-store", "Vary": "Authorization, Cookie"} if coordinates else None
    return FileResponse(p, media_type=mimetypes.guess_type(str(p))[0], headers=headers)


@app.get("/api/health")
def health():
    return {"ok": True, "name": "Montelien"}


@app.get("/api/build")
def build():
    return {"build": build_id()}


# --- frontend build (produkce) ---
if STATIC.is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.get("/{full:path}")
    async def spa(full: str):
        if full.startswith(("api/", "repo/")):
            return JSONResponse({"chyba": "nenalezeno"}, 404)
        f = STATIC / full
        if full and f.is_file():
            return FileResponse(f)
        return FileResponse(STATIC / "index.html")
