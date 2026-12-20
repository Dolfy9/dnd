"""Bojové mapy: CRUD nad 11_Mapy/bojove_mapy.json + obrázky a vlastní assety.

Soubor je kanonický — DB (battle_maps) je jen zrcadlo. Zápis zachovává
formátování souboru (indent=1, ensure_ascii=False) → nezměněné položky
zůstávají byte-identické.
"""
import json
import re
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, StringConstraints

from .. import db, security
from ..basic_map import terrain_cell
from ..config import ROOT
from ..ws import hub

router = APIRouter(prefix="/api/map/bojove", tags=["battle-maps"])

MAPY = ROOT / "11_Mapy"
JSON_F = MAPY / "bojove_mapy.json"
IMG_DIR = MAPY / "bojove"
ASSET_DIR = IMG_DIR / "assets"
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ASSET_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
MAX_IMG = 50 * 1024 * 1024
MAX_ASSET = 10 * 1024 * 1024
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")


def _load() -> dict:
    if not JSON_F.is_file():
        return {"mapy": []}
    try:
        with JSON_F.open("r", encoding="utf-8", newline="") as stream:
            return json.load(stream)
    except ValueError:
        return {"mapy": []}


def _save(doc: dict) -> None:
    JSON_F.write_bytes(json.dumps(doc, ensure_ascii=False, indent=1).encode("utf-8"))


def _find(doc: dict, mid: str) -> dict | None:
    return next((m for m in doc.get("mapy", []) if m.get("id") == mid), None)


def _db_upsert(m: dict) -> None:
    con = db.connect()
    con.execute("INSERT OR REPLACE INTO battle_maps(id,name,misto,data) VALUES(?,?,?,?)",
                (m.get("id", ""), m.get("nazev", ""), m.get("misto", ""), db.jdump(m)))
    con.commit()


def _db_delete(mid: str) -> None:
    con = db.connect()
    with con:
        con.execute("DELETE FROM battle_maps WHERE id=?", (mid,))
        con.execute("DELETE FROM basic_map_scenes WHERE map_id=?", (mid,))


def _slug(nazev: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFKD", nazev).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()[:60] or "mapa"
    return s


def strip_for_player(m: dict) -> dict:
    """Verze mapy pro hráče: bez DM poznámek, dmOnly objektů/kreseb,
    secret zdi → obyčejné zdi (neviditelné, ale mechanicky zeď)."""
    m = dict(m)
    m.pop("poznamky", None)
    if m.get("objekty"):
        m["objekty"] = [o for o in m["objekty"] if not o.get("dmOnly")]
    if m.get("kresby"):
        m["kresby"] = [k for k in m["kresby"] if not k.get("dmOnly")]
    if m.get("svetla"):
        m["svetla"] = [l for l in m["svetla"] if not l.get("dmOnly")]
    if m.get("steny"):
        m["steny"] = [{**w, "typ": "wall"} if w.get("typ") == "secret" else w
                      for w in m["steny"]]
    return m


class BasicTokenId(BaseModel):
    id: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]


class BasicPosition(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)


BasicName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
BasicColor = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
BasicPortrait = Annotated[str, StringConstraints(max_length=240)]
PORTRAIT_GROUPS = {
    "Žetony": ("11_Mapy/bojove/zetony", "Zeton_"),
    "Druhy": ("13_Druhy/obrazky", "Druh_"),
    "Povolání": ("14_Povolani/obrazky", "Povolani_"),
    "Bestiář": ("web/assets/srd/obrazky/bestiar", "Netvor_"),
}


def _portrait_file(filename: str, prefix: str) -> bool:
    return filename.startswith(prefix) and re.fullmatch(r"[^./\\]+\.webp", filename) is not None


def _valid_portrait(path: str) -> bool:
    folder, _, name = path.rpartition("/")
    return any(folder == directory and _portrait_file(name, prefix)
               and (ROOT / folder / name).is_file() for directory, prefix in PORTRAIT_GROUPS.values())


@router.get("/zakladni/portrety")
def basic_portraits(u: dict = Depends(security.user)):
    return {group: [
        {"path": f"{folder}/{art.name}", "name": art.stem.removeprefix(prefix).replace("_", " ")}
        for art in sorted((ROOT / folder).glob(f"{prefix}*.webp"))
        if _portrait_file(art.name, prefix) and art.is_file()
    ] for group, (folder, prefix) in PORTRAIT_GROUPS.items()}


class BasicAdd(BasicPosition):
    op: Literal["add"]
    name: BasicName
    color: BasicColor = "#356e8d"
    portrait: BasicPortrait | None = None


class BasicMove(BasicTokenId, BasicPosition):
    op: Literal["move"]


class BasicRename(BasicTokenId):
    op: Literal["rename"]
    name: BasicName
    color: BasicColor | None = None
    portrait: BasicPortrait | None = None


class BasicRemove(BasicTokenId):
    op: Literal["remove"]


class BasicReset(BaseModel):
    op: Literal["reset"]


class BasicToggle(BaseModel):
    op: Literal["toggle-door", "unlock-door", "toggle-source"]
    id: Annotated[str, StringConstraints(min_length=1, max_length=160)]


class BasicWeather(BaseModel):
    op: Literal["set-weather"]
    weather: Literal["", "dest", "bourka", "snih", "mlha", "popel", "vanice"] | None


class BasicDaytime(BaseModel):
    op: Literal["set-daytime"]
    daytime: Literal["day", "dusk", "night"] | None


class BasicGrid(BaseModel):
    op: Literal["set-grid"]
    grid: bool


class BasicRulerCell(BaseModel):
    x: int = Field(ge=0, le=999)
    y: int = Field(ge=0, le=999)


class BasicRulerLine(BaseModel):
    from_: BasicRulerCell = Field(alias="from")
    to: BasicRulerCell


class BasicRuler(BaseModel):
    op: Literal["set-ruler"]
    ruler: BasicRulerLine | None


BasicOperation = Annotated[
    BasicAdd | BasicMove | BasicRename | BasicRemove | BasicReset | BasicToggle | BasicWeather | BasicDaytime
    | BasicGrid | BasicRuler,
    Field(discriminator="op"),
]


def _basic_map(mid: str) -> dict:
    m = _find(_load(), mid)
    if m is None:
        raise HTTPException(404, "Mapa nenalezena")
    return m


def _basic_scene(con, mid: str) -> dict:
    row = con.execute("SELECT tokens, fixtures, environment, version FROM basic_map_scenes WHERE map_id=?", (mid,)).fetchone()
    if not row:
        return {"tokens": [], "version": 0}
    return {"tokens": db.jload(row["tokens"]), "fixtures": db.jload(row["fixtures"]),
            "environment": db.jload(row["environment"]), "version": row["version"]}


def _write_basic_scene(con, mid: str, scene: dict) -> None:
    con.execute("UPDATE basic_map_scenes SET tokens=?, fixtures=?, environment=?, version=? WHERE map_id=?",
                (db.jdump(scene["tokens"]), db.jdump(scene.get("fixtures", {})),
                 db.jdump(scene.get("environment", {})), scene["version"], mid))


def _fixture_entries(map_data: dict, key: str) -> list[dict]:
    if key == "doors":
        return [wall for wall in map_data.get("steny") or [] if wall.get("typ") == "door"]
    return [source for collection in ("svetla", "objekty")
            for source in map_data.get(collection) or [] if not source.get("dmOnly")]


def _public_scene(scene: dict, map_data: dict) -> dict:
    fixtures = {}
    for key, states in scene.get("fixtures", {}).items():
        ids = {fixture.get("id") for fixture in _fixture_entries(map_data, key)}
        public = {id_: state for id_, state in states.items() if id_ in ids}
        if public:
            fixtures[key] = public
    public = {key: scene[key] for key in ("tokens", "version")}
    if fixtures:
        public["fixtures"] = fixtures
    if scene.get("environment"):
        public["environment"] = scene["environment"]
    return public


def _source_group(entries: list[dict], fixture: dict) -> list[dict]:
    manifest = ASSET_DIR / "assety.json"
    assets = db.jload(manifest.read_text(encoding="utf-8"), {}) if manifest.is_file() else {}
    by_id = {asset["id"]: asset for asset in assets.get("assety", [])}

    def toggleable(source):
        if "asset" not in source:
            return True
        asset = by_id.get(source["asset"], {})
        return source.get("light") is not None or source.get("anim") or asset.get("light") is not None or any(
            asset.get(k) for k in ("prepinatelny", "anim", "srcVyp")
        )

    if not toggleable(fixture):
        raise HTTPException(404, "Světlo na mapě nenalezeno")
    return [source for source in entries if (source.get("x"), source.get("y")) ==
            (fixture.get("x"), fixture.get("y")) and toggleable(source)]


def _toggle_basic_fixture(scene: dict, map_data: dict, operation: BasicToggle, user: dict) -> None:
    key = "sources" if operation.op == "toggle-source" else "doors"
    entries = _fixture_entries(map_data, key)
    fixture = next((f for f in entries if f.get("id") == operation.id), None)
    if fixture is None:
        raise HTTPException(404, "Dveře nebo světlo na mapě nenalezeny")
    states = scene.setdefault("fixtures", {}).setdefault(key, {})
    if key == "sources":
        group = _source_group(entries, fixture)
        on = not any(states.get(source["id"], source.get("zap") is not False) for source in group)
        states.update({source["id"]: on for source in group})
    else:
        opened = states.get(operation.id, bool(fixture.get("open")))
        if operation.op == "unlock-door":
            if not security.can_edit(user):
                raise HTTPException(403, "Zamčené dveře může odemknout jen PJ")
            if not fixture.get("locked"):
                raise HTTPException(409, "Dveře nejsou zamčené")
            states[operation.id] = True
        elif fixture.get("locked") and not opened:
            raise HTTPException(409 if security.can_edit(user) else 403, "Dveře jsou zamčené")
        else:
            states[operation.id] = not opened


@router.get("/{mid}/zakladni/mapa")
def basic_map(mid: str, u: dict = Depends(security.user)):
    m = strip_for_player(_basic_map(mid))
    m.pop("mlha", None)
    m.pop("stretnuti", None)
    return m


@router.get("/{mid}/zakladni")
def basic_scene(mid: str, response: Response, u: dict = Depends(security.user)):
    m = _basic_map(mid)
    response.headers["Cache-Control"] = "no-store"
    return _public_scene(_basic_scene(db.connect(), mid), m)


@router.post("/{mid}/zakladni")
async def update_basic_scene(mid: str, operation: BasicOperation, u: dict = Depends(security.user)):
    m = _basic_map(mid)
    if isinstance(operation, (BasicAdd, BasicRename)) and operation.portrait is not None and not _valid_portrait(operation.portrait):
        raise HTTPException(422, "Neplatný portrét žetonu")
    con = db.connect()
    with con:
        con.execute("INSERT INTO basic_map_scenes(map_id) VALUES(?) ON CONFLICT(map_id) DO NOTHING", (mid,))
        scene = _basic_scene(con, mid)
        tokens = scene["tokens"]
        if isinstance(operation, BasicPosition):
            grid = m.get("mrizka") or []
            if operation.y >= len(grid) or operation.x >= min(len(grid[0]) or 1, len(grid[operation.y])):
                raise HTTPException(422, "Žeton musí být uvnitř mapy")
            terrain = terrain_cell(m, operation.x, operation.y)
        if isinstance(operation, BasicAdd):
            if len(tokens) >= 250:
                raise HTTPException(409, "Mapa už má 250 žetonů")
            token = {"id": uuid.uuid4().hex, "name": operation.name, "color": operation.color, "terrain": terrain}
            if operation.portrait:
                token["portrait"] = operation.portrait
            tokens.append(token)
        elif isinstance(operation, BasicReset):
            tokens.clear()
        elif isinstance(operation, BasicToggle):
            _toggle_basic_fixture(scene, m, operation, u)
        elif isinstance(operation, (BasicWeather, BasicDaytime)):
            if not security.can_edit(u):
                raise HTTPException(403, "Počasí a denní dobu může měnit jen PJ")
            key, value = ("weather", operation.weather) if isinstance(operation, BasicWeather) else ("daytime", operation.daytime)
            if value is None:
                scene["environment"].pop(key, None)
            else:
                scene["environment"][key] = value
        elif isinstance(operation, (BasicGrid, BasicRuler)):
            if not security.can_edit(u):
                raise HTTPException(403, "Mřížku a měření může zobrazit jen PJ")
            env = scene.setdefault("environment", {})
            if isinstance(operation, BasicGrid):
                if operation.grid:
                    env["grid"] = True
                else:
                    env.pop("grid", None)
            elif operation.ruler is None:
                env.pop("ruler", None)
            else:
                env["ruler"] = {"from": operation.ruler.from_.model_dump(), "to": operation.ruler.to.model_dump()}
        else:
            token = next((t for t in tokens if t["id"] == operation.id), None)
            if token is None:
                raise HTTPException(404, "Žeton už na mapě není")
            if isinstance(operation, BasicRemove):
                tokens.remove(token)
            elif isinstance(operation, BasicRename):
                token["name"] = operation.name
                if operation.color is not None:
                    token["color"] = operation.color
                if "portrait" in operation.model_fields_set:
                    if operation.portrait:
                        token["portrait"] = operation.portrait
                    else:
                        token.pop("portrait", None)
            elif isinstance(operation, BasicMove):
                token["terrain"] = terrain
        scene["version"] += 1
        _write_basic_scene(con, mid, scene)
    public = _public_scene(scene, m)
    await hub.broadcast(f"basic-map:{mid}", "tokens", public)
    return public


@router.post("")
def create_map(b: dict, u: dict = Depends(security.require("editor"))):
    nazev = (b.get("nazev") or "Nová mapa").strip()
    mid = _slug(nazev)
    doc = _load()
    ids = {m.get("id") for m in doc.get("mapy", [])}
    base = mid
    i = 2
    while mid in ids:
        mid = f"{base}-{i}"
        i += 1
    m = {
        "id": mid, "nazev": nazev, "podklad": b.get("podklad", "jine"),
        "osvetleni": b.get("osvetleni", "Bright Light"),
        "start": b.get("start", {"druzina": []}),
        "mrizka": b.get("mrizka") or ["." * 20 for _ in range(15)],
    }
    for k in ("mlha", "textury", "malba", "interiery", "trasy", "atmosfera", "pocasi", "vyska", "steny", "objekty", "kresby", "svetla",
              "poznamky", "mrizkaStyl", "kalibrace", "obrazek", "misto",
              "popis", "stretnuti"):
        if b.get(k) is not None:
            m[k] = b[k]
    doc.setdefault("mapy", []).append(m)
    _save(doc)
    _db_upsert(m)
    return {"ok": True, "id": mid, "mapa": m}


@router.put("/{mid}")
async def update_map(mid: str, b: dict, u: dict = Depends(security.require("editor"))):
    doc = _load()
    m = _find(doc, mid)
    if m is None:
        raise HTTPException(404, "mapa nenalezena")
    b = dict(b)
    b.pop("id", None)  # id se nemění
    if "posunMrizky" in b:
        offset = b.pop("posunMrizky")
        if not isinstance(offset, list) or len(offset) != 2 or any(type(n) is not int for n in offset):
            raise HTTPException(422, "Neplatný posun mřížky")
        if offset == [0, 0]:
            m.pop("posunMrizky", None)
        else:
            m["posunMrizky"] = offset
    for k, v in b.items():
        if v is None and (k == "obrazek" or k in m):
            m.pop(k, None)
        else:
            m[k] = v
    _save(doc)
    _db_upsert(m)
    await hub.broadcast(f"basic-map:{mid}", "grid")
    return {"ok": True, "mapa": m}


def _battle_dependencies(mid: str) -> list[dict]:
    rows = db.connect().execute("SELECT id, name, map_ref, state FROM battles ORDER BY name, id")
    dependencies = []
    for row in rows:
        data = db.jload(row["state"]) or {}
        tactical = data.get("stav_boje") or {}
        if mid in (row["map_ref"], data.get("mapa"), tactical.get("map")):
            dependencies.append({"id": row["id"], "name": row["name"]})
    return dependencies


@router.get("/{mid}/zavislosti")
def map_dependencies(mid: str, u: dict = Depends(security.require("editor"))):
    return {"boje": _battle_dependencies(mid)}


@router.delete("/{mid}")
def delete_map(mid: str, u: dict = Depends(security.require("editor"))):
    doc = _load()
    m = _find(doc, mid)
    if m is None:
        raise HTTPException(404, "mapa nenalezena")
    if _battle_dependencies(mid):
        raise HTTPException(409, "Tuto mapu stále používá nejméně jeden boj.")
    doc["mapy"] = [x for x in doc["mapy"] if x.get("id") != mid]
    _save(doc)
    _db_delete(mid)
    for ext in IMG_EXT:
        f = IMG_DIR / f"{mid}{ext}"
        if f.is_file():
            f.unlink()
    return {"ok": True}


@router.post("/{mid}/obrazek")
async def upload_obrazek(mid: str, file: UploadFile,
                         u: dict = Depends(security.require("editor"))):
    doc = _load()
    m = _find(doc, mid)
    if m is None:
        raise HTTPException(404, "mapa nenalezena")
    ext = ("." + (file.filename or "").rsplit(".", 1)[-1]).lower() if "." in (file.filename or "") else ""
    if ext not in IMG_EXT or not (file.content_type or "").startswith(("image/", "application/octet")):
        raise HTTPException(400, "jen obrázky (jpg/png/webp/gif)")
    data = await file.read()
    if len(data) > MAX_IMG:
        raise HTTPException(413, "obrázek je příliš velký (max 50 MB)")
    IMG_DIR.mkdir(exist_ok=True)
    for e in IMG_EXT:  # staré varianty pryč
        old = IMG_DIR / f"{mid}{e}"
        if old.is_file():
            old.unlink()
    (IMG_DIR / f"{mid}{ext}").write_bytes(data)
    rel = f"bojove/{mid}{ext}"
    changed = m.get("obrazek") != rel
    m["obrazek"] = rel
    _save(doc)
    _db_upsert(m)
    if changed:
        await hub.broadcast(f"basic-map:{mid}", "grid")
    return {"ok": True, "obrazek": rel}


@router.post("/{mid}/duplikat")
def duplicate_map(mid: str, u: dict = Depends(security.require("editor"))):
    doc = _load()
    m = _find(doc, mid)
    if m is None:
        raise HTTPException(404, "mapa nenalezena")
    ids = {x.get("id") for x in doc.get("mapy", [])}
    base = f"{mid}-kopie"
    nid, i = base, 2
    while nid in ids:
        nid = f"{base}-{i}"
        i += 1
    kopie = json.loads(json.dumps(m, ensure_ascii=False))
    kopie["id"] = nid
    kopie["nazev"] = f"{m.get('nazev', mid)} (kopie)"
    kopie.pop("obrazek", None)
    idx = doc["mapy"].index(m)
    doc["mapy"].insert(idx + 1, kopie)
    _save(doc)
    _db_upsert(kopie)
    return {"ok": True, "id": nid, "mapa": kopie}


@router.get("/assets")
def list_assets(u: dict | None = Depends(security.optional)):
    out = []
    if ASSET_DIR.is_dir():
        for f in sorted(ASSET_DIR.iterdir()):
            if f.suffix.lower() in ASSET_EXT:
                out.append({"id": f"img:assets/{f.name}", "nazev": f.stem,
                            "src": f"/repo/11_Mapy/bojove/assets/{f.name}"})
    return {"assets": out}


@router.post("/assets")
async def upload_asset(file: UploadFile, u: dict = Depends(security.require("editor"))):
    name = file.filename or f"asset-{uuid.uuid4().hex[:6]}"
    ext = ("." + name.rsplit(".", 1)[-1]).lower() if "." in name else ".png"
    if ext not in ASSET_EXT:
        raise HTTPException(400, "nepodporovaný typ souboru")
    data = await file.read()
    if len(data) > MAX_ASSET:
        raise HTTPException(413, "soubor je příliš velký (max 10 MB)")
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    stem = _slug(name.rsplit(".", 1)[0]) or "asset"
    fn = f"{stem}{ext}"
    i = 2
    while (ASSET_DIR / fn).exists():
        fn = f"{stem}-{i}{ext}"
        i += 1
    (ASSET_DIR / fn).write_bytes(data)
    aid = f"img:{fn}"
    # zapsat do manifestu (custom položka — mapa_assety.py ji při reindexu zachová)
    mf = ASSET_DIR / "assety.json"
    doc2 = {"assety": []}
    if mf.is_file():
        try:
            with mf.open("r", encoding="utf-8", newline="") as stream:
                doc2 = json.load(stream)
        except ValueError:
            pass
    doc2.setdefault("assety", [e for e in doc2.get("assety", []) if e.get("id") != aid])
    doc2["assety"].append({"id": aid, "nazev": stem, "kategorie": "Vlastní",
                           "src": f"bojove/assets/{fn}", "custom": True})
    mf.write_bytes(json.dumps(doc2, ensure_ascii=False, indent=1).encode("utf-8"))
    return {"ok": True, "id": aid, "src": f"/repo/11_Mapy/bojove/assets/{fn}"}
