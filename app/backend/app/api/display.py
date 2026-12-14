"""Obrazovka hráčů: promítané obrazovky pro hráče.

Soukromí z principu: všechny GET endpointy vrací hráčsky bezpečná data
bez ohledu na roli volajícího (boj přes player_view, stránka přes player_body).
Ovládání (PUT/PATCH/POST/DELETE) je jen pro editory.
"""
import re
import time
import unicodedata
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .. import db, render, security
from ..config import ROOT
from ..ingest import markdown as M
from ..ws import hub
from . import battles as battles_mod
from .pages import _mention_pairs, _page_row

router = APIRouter(prefix="/api/display", tags=["display"])

SID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
IMG_EXT = {".webp", ".png", ".jpg", ".jpeg", ".gif", ".svg"}
MODES = ("prazdna", "boj", "iniciativa", "obrazek", "text", "stranka")
DEFAULT_SID = "hlavni"


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid")
    layout: Literal["vpravo", "dole"] = "vpravo"
    camera: Literal["pj", "tah", "cela"] = "pj"
    names: bool = True
    kenburns: bool = False


class Content(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["prazdna", "boj", "iniciativa", "obrazek", "text", "stranka"] = "prazdna"
    curtain: bool = False
    battle_id: str = ""
    page_path: str = ""
    image: str = ""
    title: str = ""
    text: str = Field(default="", max_length=20000)
    scroll: float = Field(default=0, ge=0, le=1)
    options: Options = Options()


class ContentPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Optional[Literal["prazdna", "boj", "iniciativa", "obrazek", "text", "stranka"]] = None
    curtain: Optional[bool] = None
    battle_id: Optional[str] = None
    page_path: Optional[str] = None
    image: Optional[str] = None
    title: Optional[str] = None
    text: Optional[str] = Field(default=None, max_length=20000)
    scroll: Optional[float] = Field(default=None, ge=0, le=1)
    options: Optional[Options] = None


def _row(sid: str):
    if not SID_RE.match(sid):
        raise HTTPException(404, "obrazovka nenalezena")
    r = db.connect().execute("SELECT * FROM display_screens WHERE id=?", (sid,)).fetchone()
    if not r and sid == DEFAULT_SID:
        _create(DEFAULT_SID, "Hlavní obrazovka")
        r = db.connect().execute("SELECT * FROM display_screens WHERE id=?", (sid,)).fetchone()
    if not r:
        raise HTTPException(404, "obrazovka nenalezena")
    return r


def _create(sid: str, name: str) -> None:
    db.connect().execute(
        "INSERT OR IGNORE INTO display_screens(id,name,content,version,updated_at) VALUES(?,?,?,0,?)",
        (sid, name, db.jdump(Content().model_dump()), db.now()))
    db.connect().commit()


def _slug(name: str) -> str:
    ascii_name = unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")[:41] or "obrazovka"


def _battle_or_422(bid: str):
    if not db.connect().execute("SELECT 1 FROM battles WHERE id=?", (bid,)).fetchone():
        raise HTTPException(422, "boj neexistuje")


def _page_or_422(path: str) -> str:
    """Vrátí normalizovanou cestu stránky; tajná stránka → 422."""
    rel = path.replace("\\", "/").lstrip("/").rstrip("/")
    cands = [rel] if rel.lower().endswith(".md") else [rel + ".md", rel]
    file = next(((ROOT / c) for c in cands if (ROOT / c).is_file()), None)
    if not file:
        raise HTTPException(422, "stránka neexistuje")
    rel = file.relative_to(ROOT).as_posix()
    row = _page_row(rel)
    secret = bool(row["secret"]) if row else bool(M.split_front(file.read_text(encoding="utf-8"))[0].get("tajne"))
    if secret:
        raise HTTPException(422, "Tajnou stránku nelze promítnout")
    return rel


def _image_or_422(image: str) -> str:
    """Vrátí src pro promítání: /repo/... cesta nebo http(s) URL."""
    image = image.strip()
    if not image:
        raise HTTPException(422, "obrázek není vyplněn")
    if image.startswith("http://") or image.startswith("https://"):
        return image
    if re.match(r"^[a-z][a-z0-9+.-]*:", image, re.I):
        raise HTTPException(422, "nepodporované URL obrázku")
    rel = image[len("/repo/"):] if image.startswith("/repo/") else image.lstrip("/")
    p = (ROOT / rel).resolve()
    if (p != ROOT and ROOT not in p.parents) or "prilohy" in p.parts or p.suffix.lower() not in IMG_EXT:
        raise HTTPException(422, "neplatná cesta obrázku")
    if not p.is_file():
        raise HTTPException(422, "soubor obrázku nenalezen")
    return "/repo/" + p.relative_to(ROOT).as_posix()


def _validate(c: Content) -> Content:
    if c.mode in ("boj", "iniciativa"):
        if not c.battle_id:
            raise HTTPException(422, "chybí battle_id")
        _battle_or_422(c.battle_id)
    elif c.mode == "stranka":
        c.page_path = _page_or_422(c.page_path)
    elif c.mode == "obrazek":
        c.image = _image_or_422(c.image)
    return c


def _resolved(sid: str, c: Content, u: dict | None) -> dict:
    if c.mode in ("boj", "iniciativa"):
        r = db.connect().execute("SELECT id,name FROM battles WHERE id=?", (c.battle_id,)).fetchone()
        return {"battle_id": r["id"], "name": r["name"]} if r else {}
    if c.mode == "stranka":
        try:
            rel = _page_or_422(c.page_path)
        except HTTPException:
            return {}  # stránka mezitím ztajnila nebo zmizela → prázdná obrazovka
        file = ROOT / rel
        meta, body, _ = M.split_front(file.read_text(encoding="utf-8"))
        player_body, _ = M.strip_dm(body)
        row = _page_row(rel)
        title = row["title"] if row else M.title_of(rel, body, meta)
        return {"title": title,
                "html": render.autolink(render.render_markdown(rel, player_body), _mention_pairs(rel, None))}
    if c.mode == "text":
        return {"html": render.render_markdown("", c.text)}
    if c.mode == "obrazek":
        try:
            return {"src": _image_or_422(c.image)}
        except HTTPException:
            return {}
    return {}


def _camera_age(content: Content) -> float | None:
    """Sekundy od poslední kamery PJ pro promítaný boj; None = žádný signál."""
    if content.mode not in ("boj", "iniciativa") or not content.battle_id:
        return None
    ts = last_camera_at.get(content.battle_id)
    return round(time.time() - ts, 1) if ts else None


def _screen_out(r, resolved: dict | None = None) -> dict:
    content = Content(**db.jload(r["content"]))
    out = {"id": r["id"], "name": r["name"], "version": r["version"],
           "content": content.model_dump(),
           "connected": hub.count(f"display:{r['id']}"),
           "camera_age": _camera_age(content)}
    if resolved is not None:
        out["resolved"] = resolved
    return out


@router.get("")
def list_screens(u: dict = Depends(security.require("editor"))):
    con = db.connect()
    _row(DEFAULT_SID)
    rows = con.execute("SELECT * FROM display_screens ORDER BY id").fetchall()
    return {"screens": [_screen_out(r) for r in rows]}


class NewScreen(BaseModel):
    name: str


@router.post("")
def create_screen(b: NewScreen, u: dict = Depends(security.require("editor"))):
    sid = _slug(b.name)
    con = db.connect()
    base, i = sid, 2
    while con.execute("SELECT 1 FROM display_screens WHERE id=?", (sid,)).fetchone():
        sid = f"{base}-{i}"[:41]
        i += 1
    _create(sid, b.name)
    db.audit(u["login"], "display.create", sid, b.name)
    return {"ok": True, "id": sid}


@router.delete("/{sid}")
def delete_screen(sid: str, u: dict = Depends(security.require("editor"))):
    if sid == DEFAULT_SID:
        raise HTTPException(400, "hlavní obrazovku nelze smazat")
    _row(sid)
    db.connect().execute("DELETE FROM display_screens WHERE id=?", (sid,))
    db.connect().commit()
    invalidate_cam_cache()
    db.audit(u["login"], "display.delete", sid)
    return {"ok": True}


@router.get("/{sid}")
def get_screen(sid: str, u: dict = Depends(security.user)):
    r = _row(sid)
    c = Content(**db.jload(r["content"]))
    return _screen_out(r, _resolved(sid, c, u))


@router.get("/{sid}/battle")
def get_battle(sid: str, u: dict = Depends(security.user)):
    """Hráčsky bezpečný stav promítaného boje – i pro DM cookie, i pro nesdílený boj."""
    r = _row(sid)
    c = Content(**db.jload(r["content"]))
    if c.mode not in ("boj", "iniciativa") or not c.battle_id:
        raise HTTPException(404, "obrazovka nepromítá boj")
    b = db.connect().execute("SELECT * FROM battles WHERE id=?", (c.battle_id,)).fetchone()
    if not b:
        raise HTTPException(404, "boj nenalezen")
    state = battles_mod.player_view(db.jload(b["state"]), None)
    return {"id": b["id"], "name": b["name"], "version": b["version"], "state": state,
            "camera": last_camera.get(b["id"])}


async def _save(sid: str, c: Content, u: dict, action: str, validate: bool = True):
    if validate:
        _validate(c)
    con = db.connect()
    con.execute("UPDATE display_screens SET content=?,version=version+1,updated_at=? WHERE id=?",
                (db.jdump(c.model_dump()), db.now(), sid))
    con.commit()
    version = con.execute("SELECT version FROM display_screens WHERE id=?", (sid,)).fetchone()["version"]
    invalidate_cam_cache()
    await hub.broadcast(f"display:{sid}", "state", {"version": version})
    db.audit(u["login"], action, sid, c.mode)
    return {"ok": True, "version": version}


@router.put("/{sid}")
async def put_screen(sid: str, b: Content, u: dict = Depends(security.require("editor"))):
    _row(sid)
    return await _save(sid, b, u, "display.set")


@router.patch("/{sid}")
async def patch_screen(sid: str, b: ContentPatch, u: dict = Depends(security.require("editor"))):
    r = _row(sid)
    stored = db.jload(r["content"])
    patch = b.model_dump(exclude_unset=True)
    for key, value in patch.items():
        stored[key] = value
    # revalidovat jen když patch sazí na referenční pole — opona/scroll/options
    # musí projít i když promítaný cíl mezitím ztajnil nebo byl smazán
    needs_validation = bool({"mode", "battle_id", "page_path", "image"} & set(patch))
    return await _save(sid, Content(**stored), u, "display.patch", validate=needs_validation)


async def battle_changed(bid: str, version: int) -> None:
    """Fan-out: promítané obrazovky s tímto bojem dostanou event 'battle'."""
    for r in db.connect().execute("SELECT id,content FROM display_screens").fetchall():
        c = db.jload(r["content"])
        if c.get("battle_id") == bid and c.get("mode") in ("boj", "iniciativa"):
            await hub.broadcast(f"display:{r['id']}", "battle", {"version": version})


# ---------- kamera PJ → displeje ----------

last_camera: dict[str, dict] = {}
last_camera_at: dict[str, float] = {}  # battle_id → čas posledního cam (epoch s)
_cam_sids: dict[str, set[str]] | None = None  # battle_id → {sid} pro options.camera=="pj"

BID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,60}$")


def _cam_sids_map() -> dict[str, set[str]]:
    """Lazy mapa boj → obrazovky v režimu 'Podle PJ'. Zinvaliduje se při zápisu/smazání obrazovky."""
    global _cam_sids
    if _cam_sids is None:
        _cam_sids = {}
        for r in db.connect().execute("SELECT id,content FROM display_screens").fetchall():
            c = db.jload(r["content"])
            if (c.get("battle_id") and c.get("mode") in ("boj", "iniciativa")
                    and (c.get("options") or {}).get("camera") == "pj"):
                _cam_sids.setdefault(c["battle_id"], set()).add(r["id"])
    return _cam_sids


def invalidate_cam_cache() -> None:
    global _cam_sids
    _cam_sids = None


async def handle_camera(bid: str, rect: dict) -> bool:
    """WS op 'cam' od editora: validace, paměť, fan-out na obrazovky v režimu pj."""
    if not BID_RE.match(str(bid)):
        return False
    try:
        cx, cy, w, h = (float(rect[k]) for k in ("cx", "cy", "w", "h"))
    except (KeyError, TypeError, ValueError):
        return False
    import math
    if not all(math.isfinite(v) for v in (cx, cy, w, h)) or not (0 < w <= 10000) or not (0 < h <= 10000):
        return False
    rect = {"cx": cx, "cy": cy, "w": w, "h": h}
    last_camera[bid] = rect
    last_camera_at[bid] = time.time()
    for sid in _cam_sids_map().get(bid, ()):
        await hub.broadcast(f"display:{sid}", "camera", {"battle": bid, "rect": rect})
    return True
