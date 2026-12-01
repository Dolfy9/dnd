"""Knihovna pravidel: katalogy (kouzla, bestiář, předměty, glosář, druhy,
povolání, podtřídy, pozadí, featy) + detail pro popovery (#srd-…)."""
from fastapi import APIRouter, Depends, HTTPException

from .. import book_index, db, prirucka, render, security
from ..catalog_images import rule_images
from ..item_aliases import ITEM_ALIASES
from ..item_prices import item_price
from .listing import paginate

router = APIRouter(prefix="/api/rules", tags=["rules"])

KINDS = ("spell", "monster", "item", "glossary", "species", "class", "subclass",
         "background", "feat", "background_srd", "feat_srd", "species_srd")

@router.get("/kinds")
def kinds(u: dict | None = Depends(security.optional)):
    rows = db.connect().execute(
        "SELECT kind,count(*) c FROM rules WHERE COALESCE(json_extract(data,'$.legacy'),0)=0"
        " GROUP BY kind ORDER BY kind").fetchall()
    return {"kinds": [{"kind": r["kind"], "count": r["c"]} for r in rows]}


@router.get("/list/{kind}")
def list_rules(kind: str, q: str = "", sort: str = "name", order: str = "asc",
               page: int = 1, size: int = 0, zdroj: str = "", katalog: bool = False, legacy: bool = False,
               u: dict | None = Depends(security.optional)):
    """Sloučený seznam oficiálního + vlastního obsahu.

    Každá položka má `vlastni` (bool) a případně `stranka` (cesta .md entity).
    `zdroj=vlastni` → jen vlastní obsah, `zdroj=oficialni` → jen oficiální.
    """
    if kind not in KINDS:
        raise HTTPException(404, "neznámý druh")
    con = db.connect()
    q = q.strip()
    if q:
        alias_names = [name for name, aliases in ITEM_ALIASES.items()
                       if any(q.casefold() in alias.casefold() for alias in aliases)] if kind == "item" else []
        alias_clause = " OR name IN (" + ",".join("?" for _ in alias_names) + ")" if alias_names else ""
        rows = con.execute(
            "SELECT key,name,data FROM rules WHERE kind=? AND (name LIKE ?" + alias_clause + ") ORDER BY name LIMIT 2000",
            (kind, f"%{q}%", *alias_names)).fetchall()
    else:
        rows = con.execute("SELECT key,name,data FROM rules WHERE kind=? ORDER BY name", (kind,)).fetchall()
    items = []
    for r in rows:
        data = db.jload(r["data"])
        if not prirucka.allowed(data, legacy and katalog):
            continue
        vlastni = bool(data.get("vlastni"))
        if zdroj == "vlastni" and not vlastni:
            continue
        if zdroj == "oficialni" and vlastni:
            continue
        if kind == "class" and katalog:
            data["kategorie"] = prirucka.class_category(data)
        if kind == "item":
            data = item_price(r["name"], data)
        item = {"key": r["key"], "name": r["name"], "vlastni": vlastni,
                "stranka": data.get("stranka"), "data": data}
        if kind == "item" and not vlastni and r["name"] in ITEM_ALIASES:
            item["alias"], item["alias_cs"] = ITEM_ALIASES[r["name"]]
        items.append(item)
    q_fields = ("name", "alias", "alias_cs")
    if katalog and zdroj != "vlastni" and kind in book_index.FILES:
        if q:
            items = paginate(items, q=q, q_fields=q_fields, sort="")["items"]
        existing = {book_index.name_key(item["name"]) for item in items if not item["data"].get("legacy")}
        search = book_index.name_key(q)
        for key, name, data in book_index.rows(kind, include_features=False):
            normalized = book_index.name_key(name)
            if prirucka.allowed(data, legacy) and normalized not in existing and search in normalized:
                if kind == "item":
                    data = item_price(name, data)
                items.append({"key": key, "name": name, "vlastni": False,
                              "stranka": None, "data": data})
        q = ""
    result = paginate(items, q=q, q_fields=q_fields, sort=sort, order=order, page=page, size=size)
    if katalog:
        for item in result["items"]:
            path = item["stranka"]
            item["nahledy"] = rule_images(kind, item["key"], item["data"])
            if path:
                item["url"] = render.page_url(path)
            elif kind == "class" and prirucka.allowed(item["data"]):
                item["url"] = "/prirucka/povolani/" + prirucka.slug(item["key"])
    return result


# alias pro SRD kotvy (#srd-bestiar-Ghoul → monster/Ghoul)
SRD_MAP = {"bestiar": "monster", "predmety": "item", "glosar": "glossary"}


@router.get("/srd/{typ}/{key:path}")
def srd_detail(typ: str, key: str, u: dict | None = Depends(security.optional)):
    kind = SRD_MAP.get(typ, typ)
    return rule_detail(kind, key.replace("_", " "), u=u)


@router.get("/{kind}/{key:path}")
def rule_detail(kind: str, key: str, html: bool = False, legacy: bool = False,
                u: dict | None = Depends(security.optional)):
    r = db.connect().execute("SELECT kind,key,name,data FROM rules WHERE kind=? AND key=?",
                             (kind, key)).fetchone()
    if not r:
        # fallback: hledej podle jména (case-insensitive)
        r = db.connect().execute(
            "SELECT kind,key,name,data FROM rules WHERE kind=? AND name=? COLLATE NOCASE"
            " AND (? OR COALESCE(json_extract(data,'$.legacy'),0)=0)"
            " ORDER BY COALESCE(json_extract(data,'$.legacy'),0), key",
            (kind, key.replace("_", " "), legacy)).fetchone()
    if not r:
        if kind == "class":
            normalized = book_index.name_key(key.replace("_", " "))
            for class_key, name, data in book_index.rows(kind):
                if book_index.name_key(name) == normalized:
                    result = {"kind": kind, "key": class_key, "name": name, "data": data}
                    if html:
                        result["html"] = prirucka.detail_html(kind, data)
                    return result
        raise HTTPException(404, "položka nenalezena")
    data = db.jload(r["data"])
    if kind == "item":
        data = item_price(r["name"], data)
    if not prirucka.allowed(data, legacy):
        raise HTTPException(404, "položka nenalezena")
    result = {"kind": r["kind"], "key": r["key"], "name": r["name"], "data": data}
    if html:
        result["html"] = prirucka.detail_html(kind, data)
    return result
