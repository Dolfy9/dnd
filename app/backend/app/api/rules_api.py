"""Knihovna pravidel: katalogy (kouzla, bestiář, předměty, glosář, druhy,
povolání, podtřídy, pozadí, featy) + detail pro popovery (#srd-…)."""
import json

from fastapi import APIRouter, Depends, HTTPException

from .. import db, render, security
from ..config import ROOT
from .listing import paginate

router = APIRouter(prefix="/api/rules", tags=["rules"])

KINDS = ("spell", "monster", "item", "glossary", "species", "class", "subclass",
         "background", "feat", "background_srd", "feat_srd", "species_srd")

ASSETS = ROOT / "web" / "assets"


def _handbook_translations(name: str) -> dict[str, str]:
    try:
        return json.loads((ASSETS / "preklad" / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


HANDBOOK_TRANSLATIONS = {
    **_handbook_translations("bestiar_cs.json"),
    **_handbook_translations("pravidla_cs.json"),
}


@router.get("/handbook/chapters")
def handbook_chapters():
    chapters = {}
    for name in ("pravidla_hry", "tvorba_postavy"):
        path = f"web/assets/srd/kapitoly/{name}.md"
        chapters[name] = render.render_markdown(path, (ROOT / path).read_text(encoding="utf-8"))
    return {"chapters": chapters, "translations": HANDBOOK_TRANSLATIONS}


@router.get("/kinds")
def kinds(u: dict | None = Depends(security.optional)):
    rows = db.connect().execute(
        "SELECT kind,count(*) c FROM rules GROUP BY kind ORDER BY kind").fetchall()
    return {"kinds": [{"kind": r["kind"], "count": r["c"]} for r in rows]}


@router.get("/list/{kind}")
def list_rules(kind: str, q: str = "", sort: str = "name", order: str = "asc",
               page: int = 1, size: int = 0, zdroj: str = "",
               u: dict | None = Depends(security.optional)):
    """Sloučený seznam oficiálního + vlastního obsahu.

    Každá položka má `vlastni` (bool) a případně `stranka` (cesta .md entity).
    `zdroj=vlastni` → jen vlastní obsah, `zdroj=oficialni` → jen oficiální.
    """
    if kind not in KINDS:
        raise HTTPException(404, "neznámý druh")
    con = db.connect()
    if q:
        rows = con.execute(
            "SELECT key,name,data FROM rules WHERE kind=? AND name LIKE ? ORDER BY name LIMIT 2000",
            (kind, f"%{q}%")).fetchall()
    else:
        rows = con.execute("SELECT key,name,data FROM rules WHERE kind=? ORDER BY name", (kind,)).fetchall()
    items = []
    for r in rows:
        data = db.jload(r["data"])
        vlastni = bool(data.get("vlastni"))
        if zdroj == "vlastni" and not vlastni:
            continue
        if zdroj == "oficialni" and vlastni:
            continue
        items.append({"key": r["key"], "name": r["name"], "vlastni": vlastni,
                      "stranka": data.get("stranka"), "data": data})
    return paginate(items, q=q, q_fields=("name",), sort=sort, order=order, page=page, size=size)


@router.get("/{kind}/{key}")
def rule_detail(kind: str, key: str, u: dict | None = Depends(security.optional)):
    r = db.connect().execute("SELECT kind,key,name,data FROM rules WHERE kind=? AND key=?",
                             (kind, key)).fetchone()
    if not r:
        # fallback: hledej podle jména (case-insensitive)
        r = db.connect().execute(
            "SELECT kind,key,name,data FROM rules WHERE kind=? AND name=? COLLATE NOCASE",
            (kind, key.replace("_", " "))).fetchone()
    if not r:
        raise HTTPException(404, "položka nenalezena")
    return {"kind": r["kind"], "key": r["key"], "name": r["name"], "data": db.jload(r["data"])}


# alias pro SRD kotvy (#srd-bestiar-Ghoul → monster/Ghoul)
SRD_MAP = {"bestiar": "monster", "predmety": "item", "glosar": "glossary"}


@router.get("/srd/{typ}/{key}")
def srd_detail(typ: str, key: str, u: dict | None = Depends(security.optional)):
    kind = SRD_MAP.get(typ, typ)
    return rule_detail(kind, key.replace("_", " "), u)
