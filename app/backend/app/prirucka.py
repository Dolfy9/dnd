"""Příručka hráče – kapitoly v pořadí PHB 2024 sestavené z dat v repu.

Struktura: web/assets/srd/prirucka.json (sdílená s MkDocs buildem).
Data: tabulka rules (oficiální 2024 + vlastní obsah), SRD kapitoly (Markdown),
české překlady z web/assets/preklad. Legacy (2014) obsah se vyřazuje.
"""
import html as H
import json
import re
import unicodedata
from fractions import Fraction
from functools import lru_cache
from urllib.parse import quote

import markdown
from markdown.extensions.toc import slugify_unicode, unique

from . import book_index, db, render
from .config import ROOT
from .catalog_images import rule_images
from .ingest import tcoe_pdf
from .item_aliases import ITEM_ALIASES
from .item_prices import item_price, price_label

A = ROOT / "web" / "assets"
PHB_TRIDY = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin",
             "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"]
FILTR_NAZVY = {"zdroj": "Zdroj", "velikost": "Velikost", "kategorie": "Kategorie", "uroven": "Úroveň",
               "skola": "Škola", "tridy": "Povolání", "cr": "CR", "stitek": "Štítek", "trida": "Povolání"}
GLOS_LINK = {"Condition", "Action", "Hazard", "Area of Effect"}
GLOS_EXTRA = {"Advantage", "Disadvantage", "Concentration", "Bloodied", "Difficult Terrain", "Heroic Inspiration",
              "Temporary Hit Points", "Exhaustion", "Opportunity Attack", "Darkvision", "Long Rest", "Short Rest"}
UNTAGGED_CONDITIONS = {"Deafened", "Incapacitated", "Paralyzed"}
LEGACY_CHAPTERS = {"hrani-hry": "hra", "tvorba-postavy": "tvorba", "povolani": "povolani",
                   "puvod-postavy": "puvod", "odbornosti": "featy", "vybaveni": "vybava",
                   "kouzla": "kouzla", "multiverzum": "multivesmir", "tvorove": "tvorove", "glosar": "glosar"}
LEGACY_SECTIONS = {"puvodni": "origin", "obecne": "general", "bojove-styly": "fighting-style",
                   "epicke": "epic-boon", "vystroj": "dobrodruzna", "statbloky": "zvirata", "hesla": "glosar"}


def _j(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


@lru_cache(None)
def _cs() -> dict:
    return _j(A / "preklad" / "pravidla_cs.json", {})


@lru_cache(None)
def _cs_bestiar() -> dict:
    return _j(A / "preklad" / "bestiar_cs.json", {})


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-") or "x"


def esc(s) -> str:
    return H.escape(str(s if s is not None else ""), quote=False)


def allowed(d: dict, legacy: bool = False) -> bool:
    return legacy or not d.get("legacy")


# ---------- text → HTML ----------

_LEAD = re.compile(r"^((?:[A-Z][\w’'&;-]*)(?: (?:[A-Z(][\w’'&;()/-]*|of|the|and|or|a|an|to|in|on|with|for|from)){0,6})\. ")


def _tr(s: str, lang: str) -> str:
    s = s.strip()
    return _cs().get(s, s) if lang == "cs" else s


def _table(title: str, cells: list[str]) -> str:
    """Tabulky v datech jsou buňky po řádcích ('|buňka') – počet sloupců odhadnout (jako MkDocs build)."""
    long = [i for i, c in enumerate(cells) if len(c) > 45]
    k = 2
    if long and long[0] - 1 >= 2 and len(cells) % (long[0] - 1) == 0:
        k = long[0] - 1
    elif len(cells) % 2:
        k = 3 if len(cells) % 3 == 0 else 2
    if cells and cells[0] in ("Name", "Název"):
        k = 1
    rows = [cells[i:i + k] for i in range(0, len(cells), k)]
    head = "".join(f"<th>{esc(c)}</th>" for c in rows[0])
    body = "".join("<tr>" + "".join(f"<td>{esc(c)}</td>" for c in r + [""] * (k - len(r))) + "</tr>" for r in rows[1:])
    cap = f"<caption>{esc(title)}</caption>" if title else ""
    return f"<table>{cap}<thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


_CTRL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def txt(t, lang: str = "cs", translate: bool = True) -> str:
    lines = _CTRL.sub("", str(t or "")).split("\n")
    out: list[str] = []
    raw: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if line.startswith("|"):
            title = ""
            if raw and len(raw[-1]) < 60 and not raw[-1].endswith("."):
                title = raw.pop()
                out.pop()
            cells = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                c = lines[i].strip()[1:]
                cells.append((_tr(c, lang) if translate else c).replace("|", "/"))
                i += 1
            out.append(_table(title, cells))
            raw.append("")
            continue
        s = _tr(line, lang) if translate else line
        raw.append(s)
        out.append("<p>" + _LEAD.sub(r"<b><i>\1.</i></b> ", esc(s), count=1) + "</p>")
        i += 1
    return "".join(out)


def _item_text(text) -> str:
    source = _CTRL.sub("", str(text or "").replace("\r\n", "\n").replace("\r", "\n"))
    source = source.replace("&", "&amp;").replace("<", "&lt;")
    source = re.sub(r"(?m)^(>[^\n|]+)\n(?=>[ \t]*\|[^\n]+\n>[ \t]*\|[ \t]*:?-)", r"\1\n>\n", source)
    source = re.sub(r"(?m)^(Table:[^\n]+)\n(?=[ \t]*\|[^\n]+\n[ \t]*\|[ \t]*:?-)", r"\1\n\n", source)
    return markdown.markdown(source, extensions=["tables", "nl2br"])


def _props(pairs) -> str:
    rows = [f"<b>{esc(k)}:</b> {esc(v)}" for k, v in pairs if v not in (None, "", [], {})]
    return f'<p class="pr-props">{"<br>".join(rows)}</p>' if rows else ""


def _rysy(rysy, lang: str, uroven: bool = False) -> str:
    if not isinstance(rysy, dict):
        return ""
    items = [(n, v if isinstance(v, dict) else {"text": v}) for n, v in rysy.items()]
    if uroven:
        items.sort(key=lambda x: (_num(x[1].get("uroven", 0)), x[0]))
    lvl = "Úroveň" if lang == "cs" else "Level"
    out = ""
    for n, v in items:
        pre = f"{lvl} {v['uroven']}: " if uroven and v.get("uroven") not in (None, "") else ""
        out += f'<h3 id="{slug(n)}">{esc(pre + n)}</h3>' + txt(v.get("text", ""), lang)
    return out


def _num(v):
    try:
        return float(Fraction(str(v).strip().split()[-1]))
    except (ValueError, ZeroDivisionError, IndexError):
        return 999.0


# ---------- data z rules ----------

def _rows(kind: str, legacy: bool = False) -> list[tuple[str, str, dict]]:
    out = []
    for r in db.connect().execute("SELECT key,name,data FROM rules WHERE kind=? ORDER BY name", (kind,)):
        d = db.jload(r["data"]) or {}
        if allowed(d, legacy):
            if kind == "item":
                d = item_price(r["name"], d)
            out.append((r["key"], r["name"], d))
    if kind in ("monster", "class"):
        existing = {book_index.name_key(name) for _, name, d in out if allowed(d)}
        out.extend(row for row in book_index.rows(kind) if book_index.name_key(row[1]) not in existing)
        out.sort(key=lambda row: row[1].casefold())
    return out


def _row(kind: str, key: str, legacy: bool = False):
    r = db.connect().execute("SELECT key,name,data FROM rules WHERE kind=? AND key=?", (kind, key)).fetchone()
    if not r:
        if kind in ("monster", "class"):
            return next((row for row in book_index.rows(kind) if row[0] == key), None)
        return None
    d = db.jload(r["data"]) or {}
    if kind == "item":
        d = item_price(r["name"], d)
    return (r["key"], r["name"], d) if allowed(d, legacy) else None


def _split(v) -> list[str]:
    if isinstance(v, list):
        return [str(x) for x in v]
    return [x.strip() for x in str(v or "").split(",") if x.strip()]


def _uroven(d) -> str:
    try:
        n = int(d.get("uroven"))
    except (TypeError, ValueError):
        return ""
    return "Cantrip" if n == 0 else f"Level {n}"


def _glossary_tag(name: str, d: dict) -> str:
    return d.get("stitek") or ("Condition" if name in UNTAGGED_CONDITIONS else "")


def class_category(data: dict) -> str:
    if data.get("vlastni"):
        return "Vlastní"
    if category := data.get("kategorie"):
        return category
    if data.get("zdroj") == "Grim Hollow: Player’s Guide (2025)":
        return "Partnerské"
    return "Třetí strany" if data.get("treti_strana") else "Oficiální"


_CATALOG_FIELDS = {
    "spell": ("skola", "cas", "dosah", "slozky", "trvani", "koncentrace", "ritual", "vyssi_urovne"),
    "monster": ("velikost", "typ", "hp", "ac", "zarovnani", "rychlost", "xp", "iniciativa", "hp_vzorec",
                "ac_detail", "atributy", "zachrany", "dovednosti", "jazyky", "imunity", "odolnosti", "zranitelnosti",
                "smysly", "pasivni_vnimani"),
    "item": ("kategorie", "druh", "typ", "cena", "cena_odhad", "cena_bezcenny", "vzacnost", "vaha", "attunement", "hmotnost", "naladeni"),
    "species": ("velikost", "typ", "rychlost", "delka_zivota", "edice", "rok", "vydavatel", "legacy", "alternativa_2024", "overeno"),
    "class": ("hit_die", "core", "rok", "vydavatel", "overeno"),
    "background": ("feat", "atributy", "dovednosti", "nastroj", "vybava"),
    "feat": ("kategorie", "predpoklad"),
    "subclass": ("trida", "rok", "vydavatel", "revize", "oznameno", "poznamka", "legacy", "alternativa_2024", "overeno"),
}


def _meta(kind: str, name: str, d: dict) -> dict:
    m = {key: d[key] for key in _CATALOG_FIELDS.get(kind, ()) if key in d}
    m.update(zdroj=d.get("zdroj") or ("Vlastní" if d.get("vlastni") else ""),
             treti_strana=d.get("treti_strana"))
    for field in ("rysy", "akce", "bonusove_akce", "reakce", "legendarni"):
        value = d.get(field)
        if isinstance(value, dict):
            m[field] = list(value)
        elif isinstance(value, list):
            m[field] = [item.get("nazev") if isinstance(item, dict) else item for item in value]
    if kind == "spell":
        m.update(uroven=_uroven(d), tridy=_split(d.get("tridy")))
    elif kind == "monster":
        m["cr"] = str(d.get("cr", ""))
    elif kind == "class":
        m["kategorie"] = class_category(d)
    elif kind == "glossary":
        m.update(stitek=_glossary_tag(name, d) or "—")
    if d.get("index_knihy"):
        m["index_knihy"] = True
    if d.get("legacy"):
        m["legacy"] = True
    return m


def _podtitul(kind: str, d: dict) -> str:
    if kind == "spell":
        return d.get("typ") or _uroven(d)
    if kind == "feat":
        p = d.get("predpoklad")
        return f"{d.get('kategorie', '')} feat" + (f" · Prerequisite: {p}" if p else "")
    if kind == "background":
        return " · ".join(x for x in (d.get("atributy"), d.get("feat")) if x)
    if kind == "species":
        return " · ".join(x for x in (d.get("typ"), d.get("velikost")) if x and x != "neověřeno")
    if kind == "item":
        return " · ".join(x for x in (d.get("kategorie"), price_label(d)) if x)
    if kind == "monster":
        return f"{d.get('velikost', '')} {d.get('typ', '')}, CR {d.get('cr', '')}"
    if kind == "glossary":
        return d.get("stitek", "")
    return ""


def _matches(kind: str, name: str, d: dict, vyber: dict | None) -> bool:
    def value(field):
        if kind == "glossary" and field == "stitek":
            return str(_glossary_tag(name, d))
        raw = str(d.get(field, ""))
        return raw.casefold() if kind == "monster" and field == "typ" else raw
    return all(value(field) in vals for field, vals in (vyber or {}).items())


def polozky(kind: str, vyber: dict | None = None, legacy: bool = False) -> list[dict]:
    out = []
    rows = _rows(kind, legacy=True) if legacy else _rows(kind)
    for key, name, d in rows:
        if not _matches(kind, name, d, vyber):
            continue
        out.append({"kind": kind, "key": key, "name": name, "podtitul": _podtitul(kind, d),
                    "zdroj": d.get("zdroj") or "", "treti_strana": bool(d.get("treti_strana")),
                    "vlastni": bool(d.get("vlastni")), "stranka": d.get("stranka"), "meta": _meta(kind, name, d),
                    "nahledy": rule_images(kind, key, d),
                    "url": _url("povolani", slug(key)) if kind == "class" and allowed(d) else None})
    return out


def _filtry(items: list[dict], pole: list[str]) -> list[dict]:
    out = []
    for p in pole:
        vals = set()
        for it in items:
            v = it["meta"].get(p)
            vals.update(v if isinstance(v, list) else [v])
        vals.discard("")
        vals.discard(None)
        if len(vals) > 1:
            key = (lambda v: (0 if v == "Cantrip" else _num(v), v)) if p in ("uroven", "cr") else (lambda v: v)
            out.append({"pole": p, "nazev": FILTR_NAZVY.get(p, p), "hodnoty": sorted(vals, key=key)})
    return out


# ---------- detail položky ----------

def _statblock(d: dict, lang: str) -> str:
    cs = _cs_bestiar() if lang == "cs" else {}
    sp = ", ".join(("" if k == "walk" else k + " ") + f"{v} ft." for k, v in (d.get("rychlost") or {}).items())
    ab = d.get("atributy") or {}
    sv = dict(z.split(" ", 1) for z in d.get("zachrany") or [] if " " in z)
    mod = lambda v: (lambda m: f"{m:+d}")((int(v) - 10) // 2)
    abil = "<table class='pr-abil'><tr>" + "".join(f"<th>{k}</th>" for k in ab) + "</tr><tr>" + "".join(
        f"<td>{v} ({mod(v)})" + (f"<br><small>save {esc(sv[k])}</small>" if k in sv else "") + "</td>" for k, v in ab.items()) + "</tr></table>"
    senses = ", ".join([f"{k} {v} ft." for k, v in (d.get("smysly") or {}).items()] + [f"Passive Perception {d.get('pasivni_vnimani', 10)}"])
    out = f"<p class='pr-sub'><i>{esc(d.get('velikost', ''))} {esc(d.get('typ', ''))}, {esc(d.get('zarovnani', ''))}</i></p>"
    hp = str(d["hp"]) if d.get("hp") is not None else ""
    if hp and d.get("hp_vzorec"):
        hp += f" ({d['hp_vzorec']})"
    out += _props([("AC", f"{d.get('ac', '')} {d.get('ac_detail') or ''}".strip()), ("Initiative", d.get("iniciativa")), ("HP", hp),
                   ("Speed", sp)]) + abil
    out += _props([("Skills", ", ".join(d.get("dovednosti") or [])), ("Resistances", d.get("odolnosti")), ("Immunities", d.get("imunity")),
                   ("Senses", senses), ("Languages", d.get("jazyky") or "—"), ("CR", f"{d.get('cr', '')} (XP {d.get('xp', 0)})")])
    for title, k in (("Traits", "rysy"), ("Actions", "akce"), ("Bonus Actions", "bonusove_akce"), ("Reactions", "reakce"), ("Legendary Actions", "legendarni")):
        if d.get(k):
            out += f"<h4>{title}</h4>" + "".join(
                f"<p><b><i>{esc(x.get('nazev', ''))}.</i></b> {esc(cs.get(x.get('text', ''), x.get('text', ''))).replace(chr(10), '<br>')}</p>"
                for x in d[k])
    return out


def _index_feature_table(rows: list[tuple[int, str]], en: bool) -> str:
    levels = "Level" if en else "Úroveň"
    features = "Features" if en else "Schopnosti"
    cells = "".join(f"<tr><td>{esc(level)}</td><td>{html}</td></tr>" for level, html in rows)
    return f"<table class='pr-level'><thead><tr><th>{levels}</th><th>{features}</th></tr></thead><tbody>{cells}</tbody></table>"


def _index_class_html(d: dict, lang: str) -> str:
    en = lang == "en"
    unknown = "Unverified" if en else "neověřeno"
    label = "Playtest (UA)" if d.get("kategorie") == "Playtest" else ("Full text in book" if en else "Plný text v knize")
    core = d["core"]
    fields = [("Publisher" if en else "Vydavatel", d["vydavatel"]),
              ("Hit Die", f"d{d['hit_die']}" if d.get("hit_die") else unknown)]
    for key, cs in (("Primary Ability", "Hlavní atribut"), ("Saving Throw Proficiencies", "Záchranné hody"),
                    ("Armor Training", "Zbroje"), ("Weapon Proficiencies", "Zbraně"), ("Tool Proficiencies", "Nástroje")):
        fields.append((key if en else cs, core.get(key) or unknown))
    levels = d.get("stupne", {})
    mechanical = d.get("schopnosti_index", {})
    base = mechanical.get("zaklad", {})
    overview = mechanical.get("prehled", {})
    coverage = mechanical.get("omezeni")
    overview_html = ""
    if overview:
        overview_title = "Mechanics without a verified level" if en else "Mechaniky bez ověřené úrovně"
        overview_html = f"<h3>{overview_title}</h3>" + _props(list(overview.items()))
    missing = ("Detailed mechanics not verified." if en else "Podrobná mechanika není ověřená.")
    progress = []
    for level in range(1, 21):
        names = levels.get(str(level), unknown)
        facts = base.get(str(level))
        if facts:
            rendered = "<ul>" + "".join(f"<li><strong>{esc(name)}</strong> – {esc(text)}</li>" for name, text in facts.items()) + "</ul>"
            progress.append((level, esc(names) + rendered))
        else:
            progress.append((level, esc(names)))
    subclasses = d.get("podtridy_index", {})
    subclass_html = []
    for name, summary in subclasses.items():
        subclass = mechanical.get("podtridy", {}).get(name, {})
        features = subclass.get("schopnosti", [])
        table = _index_feature_table([(level, f"<strong>{esc(feature)}</strong> – {esc(text)}")
                                      for level, feature, text in features], en) if features else f"<p>{missing}</p>"
        source = _related(H.escape(subclass["url"]), "Source" if en else "Zdroj podpovolání") if subclass.get("url") else ""
        subclass_html.append(f"<details class='pr-calc'><summary>{esc(name)}</summary>"
                             f"<div class='mk'><p>{esc(summary)}</p>{table}{source}</div></details>")
    sources = "".join(_related(H.escape(url), title) for url, title in d.get("citace", {}).items())
    notice = ""
    if mechanical and d["vydavatel"] == "Mage Hand Press":
        notice = ("These summaries are not endorsed by Mage Hand Press." if en else
                  "Tato shrnutí nejsou schválená vydavatelstvím Mage Hand Press.")
        notice = f"<p>{notice}</p>"
    base_note = ("Detailed mechanics are not verified for every class." if en else
                 "Podrobná mechanika není ověřená u všech uvedených schopností.")
    return (f"<p>{label}: <strong>{esc(d['zdroj'])}</strong>.</p>"
            + f"<p>{esc(d['koncept'])}</p>" + _props(fields)
            + (f"<p>{esc(coverage)}</p>" if coverage else "")
            + overview_html
            + f'<h3 id="postup">{"Class progression" if en else "Postup povolání"}</h3>'
            + (f"<p>{base_note}</p>" if levels and not base else "")
            + _index_feature_table(progress, en)
            + f'<h3 id="podtridy">{"Subclasses" if en else "Podpovolání"}</h3>'
            + ("".join(subclass_html) or f"<p>{unknown}</p>")
            + f'<h3 id="zdroje">{"Sources" if en else "Zdroje"}</h3>' + f"<p>{esc(d['licence'])}</p>"
            + notice + _related(H.escape(d["url"]), "Open source" if en else "Otevřít zdroj") + sources)


def detail_html(kind: str, d: dict, lang: str = "cs") -> str:
    if d.get("kniha") == tcoe_pdf.BOOK:
        pages = d["pdf_strany"]
        page, last = pages
        span = str(d["strana"]) if page == last else f"{d['strana']}–{last - 1}"
        source = f"<p><strong>{esc(d['zdroj'])}</strong> · Legacy · str. {esc(span)}</p>"
        pdf = (f'<p><a href="/api/prirucka/legacy/tcoe.pdf#page={page}" target="_blank" rel="noopener">'
               "Otevřít stranu v místním PDF ↗</a></p>")
        features = d.get("rysy") or {}
        outline = ("<ul>" + "".join(f"<li>{esc(name)} – úroveň {esc(row['uroven'])}</li>"
                                   for name, row in features.items()) + "</ul>") if features else ""
        return source + pdf + outline + f'<pre class="pr-pdf-text">{esc(d["text"])}</pre>'
    loc = lambda: d.get("cs") if lang == "cs" and d.get("cs") else d.get("text", "")
    if kind == "class" and d.get("index_knihy"):
        return _index_class_html(d, lang)
    if kind == "spell":
        return (f"<p class='pr-sub'><i>{esc(d.get('typ') or _uroven(d))}</i></p>"
                + _props([("Casting Time", d.get("cas")), ("Range", d.get("dosah")), ("Components", d.get("slozky")), ("Duration", d.get("trvani"))])
                + txt(loc(), lang, translate=False) + (txt(d.get("vyssi_urovne"), lang) if d.get("vyssi_urovne") else ""))
    if kind == "glossary":
        return (f"<p class='pr-sub'><i>{esc(d['stitek'])}</i></p>" if d.get("stitek") else "") + txt(loc(), lang, translate=False)
    if kind == "feat":
        return f"<p class='pr-sub'><i>{esc(d.get('kategorie', ''))} feat</i></p>" + txt(d.get("text"), lang)
    if kind == "background":
        return _props([("Ability Scores", d.get("atributy")), ("Feat", d.get("feat")), ("Skill Proficiencies", d.get("dovednosti")),
                       ("Tool Proficiency", d.get("nastroj")), ("Equipment", d.get("vybava"))]) + txt(d.get("text"), lang)
    if kind == "species":
        lifespan = "Délka života" if lang == "cs" else "Lifespan"
        return (_props([("Creature Type", d.get("typ")), ("Size", d.get("velikost")), ("Speed", d.get("rychlost")),
                        (lifespan, d.get("delka_zivota"))]) + _rysy(d.get("rysy"), lang))
    if kind == "subclass":
        return _rysy(d.get("rysy"), lang, uroven=True)
    if kind == "item":
        att = d.get("attunement") not in (None, "", "False", False)
        return (_props([("Category", d.get("kategorie")), ("Cost" if lang == "en" else "Cena", price_label(d, lang)),
                        ("Weight", f"{d['vaha']} lb." if d.get("vaha") else ""), ("Attunement", "yes" if att else "")])
                + _item_text(d.get("text")))
    if kind == "monster":
        if d.get("index_knihy"):
            label = "Full text in book" if lang == "en" else "Plný text v knize"
            page = f", {'p.' if lang == 'en' else 'str.'} {d['strana']}" if d.get("strana") else ""
            link = "Open on D&D Beyond" if lang == "en" else "Otevřít na D&D Beyond"
            return (f"<p>{label}: <strong>{esc(d['zdroj'])}</strong>{esc(page)}.</p>"
                    + _props([("Creature Type" if lang == "en" else "Typ", d.get("typ")),
                              ("Size" if lang == "en" else "Velikost", d.get("velikost")), ("CR", d.get("cr"))])
                    + _related(H.escape(d["url"]), link))
        return _statblock(d, lang)
    return txt(d.get("text"), lang)


def polozka(kind: str, key: str, lang: str = "cs", legacy: bool = False) -> dict | None:
    r = _row(kind, key, legacy)
    if not r:
        return None
    key, name, d = r
    html = detail_html(kind, d, lang)
    if kind == "background" and d.get("feat"):
        feat = d["feat"]
        match = next(((k, n) for k, n, f in _rows("feat")
                      if f.get("kategorie") == "Origin" and n in (feat, feat.rsplit(" (", 1)[0])), None)
        if match:
            html += _related(_url("featy", "origin", "i-" + match[0]), f"Origin feat: {feat}")
    elif kind == "subclass" and d.get("trida"):
        parent = _row("class", d["trida"])
        if parent:
            label = "Class" if lang == "en" else "Povolání"
            html += _related(_url("povolani", slug(parent[0])), f"{label}: {parent[1]}")
    return {"kind": kind, "key": key, "name": name, "html": html, "stranka": d.get("stranka")}


# ---------- struktura ----------

def _md_parts(soubor: str) -> list[tuple[str, str]]:
    t = (A / "srd" / "kapitoly" / f"{soubor}.md").read_text(encoding="utf-8")
    parts, cur, body = [], None, []
    for line in t.split("\n"):
        if line.startswith("## "):
            if cur:
                parts.append((cur, "\n".join(body)))
            cur, body = line[3:].strip(), []
        elif cur and not line.startswith("# "):
            body.append(line)
    if cur:
        parts.append((cur, "\n".join(body)))
    return parts


def _tridy() -> list[tuple[str, str, dict]]:
    rows = _rows("class")
    return sorted(rows, key=lambda r: (r[0] not in PHB_TRIDY, PHB_TRIDY.index(r[0]) if r[0] in PHB_TRIDY else 0, r[1]))

_PREHLED_TRID = {"id": "prehled", "nazev": "Přehled povolání", "typ": "seznam_trid"}


def _expand(sek: dict) -> list[dict]:
    if sek["typ"] == "kapitola":
        return [{"id": slug(t), "nazev": t, "en": t, "nazev_cs": sek.get("nazvy_cs", {}).get(t, ""),
                 "typ": "kapitola_cast", "soubor": sek["soubor"], "body": b}
                for t, b in _md_parts(sek["soubor"])]
    if sek["typ"] == "tridy":
        return [{"id": slug(k), "nazev": n, "en": n, "typ": "trida", "trida": k,
                 "index_knihy": bool(d.get("index_knihy")),
                 "treti_strana": bool(d.get("treti_strana")), "zdroj": d.get("zdroj", "")} for k, n, d in _tridy()]
    return [sek]


def struktura(legacy: bool = False) -> list[dict]:
    kap = _j(A / "srd" / "prirucka.json", {}).get("kapitoly", [])
    chapters = [{**k, "sekce": [s for sek in k["sekce"] for s in _expand(sek)]} for k in kap]
    if legacy and db.connect().execute(
        "SELECT 1 FROM rules WHERE json_extract(data,'$.kniha')=? LIMIT 1", (tcoe_pdf.BOOK,)
    ).fetchone():
        chapters.append({"id": tcoe_pdf.BOOK, "nazev": tcoe_pdf.SOURCE + " · Legacy", "sekce": [
            {"id": group, "nazev": cs, "en": en, "typ": "legacy", "zdroj": tcoe_pdf.SOURCE,
             "rules": ("species", "glossary") if kind == "all" else (kind,)}
            for group, (cs, en, kind) in tcoe_pdf.SECTIONS.items()]})
    return chapters


def _kap_head(k: dict) -> dict:
    return {x: k.get(x) for x in ("id", "nazev", "en", "cislo", "priloha")}


def obsah(legacy: bool = False) -> dict:
    return {"kapitoly": [{**_kap_head(k), "sekce": [
        {x: s.get(x) for x in ("id", "nazev", "en", "typ", "treti_strana", "trida", "index_knihy") if s.get(x) is not None} for s in k["sekce"]],
        **({"prehled": _PREHLED_TRID} if k["id"] == "povolani" else {})}
        for k in struktura(legacy)]}


def _url(kap: str, sek: str, anchor: str = "") -> str:
    return f"/prirucka/{kap}/{sek}" + ("#" + quote(anchor, safe="") if anchor else "")


def _related(url: str, label: str) -> str:
    return f'<p><a href="{url}">{esc(label)} →</a></p>'


def _section_rules(s: dict) -> tuple[str | None, dict | None]:
    if s["typ"] == "trida" and not s.get("index_knihy"):
        return "subclass", {"trida": [s["trida"]]}
    if s["typ"] == "seznam":
        return s["kind"], s.get("vyber")
    return None, None


def _headings(body: str, ids: set[str] | None = None) -> list[tuple[str, str, str]]:
    parts = re.split(r"^#{2,6} (.+)$", body, flags=re.M)
    if ids is None:
        ids = set()
    return [("", "", parts[0])] + [
        (unique(slugify_unicode(title.strip(), "-"), ids), title.strip(), text)
        for title, text in zip(parts[1::2], parts[2::2])
    ]


def _search_text(value, dictionary: dict) -> str:
    if isinstance(value, str):
        return value + " " + " ".join(dictionary.get(line.strip(), "") for line in value.splitlines())
    if isinstance(value, dict):
        return " ".join(str(key) + " " + _search_text(v, dictionary) for key, v in value.items()
                        if key != "cs" or dictionary)
    if isinstance(value, list):
        return " ".join(_search_text(v, dictionary) for v in value)
    return str(value) if value is not None else ""


def _fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text.casefold()) if not unicodedata.combining(c))


def presmerovani(chapter: str, anchor: str) -> str:
    kap = LEGACY_CHAPTERS.get(chapter)
    sections = next((k["sekce"] for k in struktura() if k["id"] == kap), [])
    if not kap or not sections:
        return "/prirucka"

    if kap in ("hra", "tvorba"):
        ids: set[str] = set()
        for s in sections:
            if s["typ"] != "kapitola_cast":
                continue
            heading, *subheadings = _headings(f"## {s['nazev']}\n{s['body']}", ids)[1:]
            if anchor == heading[0]:
                return _url(kap, s["id"])
            for old, new in zip(subheadings, _headings(s["body"])[1:]):
                if anchor == old[0]:
                    return _url(kap, s["id"], new[0])

    sek = LEGACY_SECTIONS.get(anchor, anchor)
    if any(s["id"] == sek for s in sections):
        return _url(kap, sek)
    if kap == "kouzla" and anchor.startswith("seznam-"):
        name = anchor.removeprefix("seznam-")
        if name in _spell_lists(_rows("spell")):
            return _url(kap, "seznamy", slug(name))
    if kap == "povolani":
        prefix, _, name = anchor.partition("-")
        for s in sections:
            if s.get("trida") == name and prefix in ("class", "podtridy"):
                return _url(kap, s["id"], "subclassy" if prefix == "podtridy" else "")

    kind, _, key = anchor.partition("-")
    eligible = [(s, vyber) for s in sections for k, vyber in [_section_rules(s)] if k == kind]
    row = _row(kind, key) if eligible else None
    if row:
        for s, vyber in eligible:
            if _matches(kind, row[1], row[2], vyber):
                return _url(kap, s["id"], "i-" + key)
    first = next((s for s in sections if not s.get("treti_strana")), sections[0])
    return _url(kap, first["id"])


def hledat(q: str, offset: int = 0, lang: str = "cs", legacy: bool = False) -> dict:
    query = " ".join(_fold(q).split())
    if len(query) < 2:
        return {"items": [], "total": 0}
    terms = query.split()
    matches: list[tuple[int, dict]] = []
    seen: set[tuple[str, str]] = set()
    rows: dict[str, list] = {}
    dictionaries = {"rules": _cs(), "monster": _cs_bestiar()} if lang == "cs" else {}

    def add(url: str, title: str, context: str, text: str = "", alias: str = "") -> None:
        names = (_fold(title), _fold(alias))
        rank = 3 if query in names else 2 if any(all(t in name for t in terms) for name in names) else 0
        if not rank:
            haystack = " ".join((*names, _fold(context + " " + text)))
            rank = 1 if all(t in haystack for t in terms) else 0
        if rank:
            matches.append((rank, {"url": url, "nazev": title, "kontext": context}))

    for k in struktura(legacy):
        for s in k["sekce"]:
            kap, sek = k["id"], s["id"]
            context = k["nazev"]
            parts = _headings(s.get("body") or s.get("md") or "")
            text = f"{s.get('en', '')} {parts[0][2]}"
            if s["typ"] == "trida":
                cl = _row("class", s["trida"])
                if cl:
                    text += " " + _search_text(cl[2], dictionaries.get("rules", {}))
            add(_url(kap, sek), s["nazev"], context, text, s.get("nazev_cs", ""))
            if s["typ"] == "legacy":
                for kind in s["rules"]:
                    key = f"legacy:{kind}"
                    if key not in rows:
                        rows[key] = _rows(kind, legacy=True)
                    for id_, name, data in rows[key]:
                        if data.get("kniha") == tcoe_pdf.BOOK and data.get("oddil") == sek:
                            add(_url(kap, sek, "i-" + id_), name, context, _search_text(data, {}))
                continue
            for anchor, title, text in parts[1:]:
                add(_url(kap, sek, anchor), title, f"{context} · {s['nazev']}", text)
            if s["typ"] == "seznamy_kouzel":
                if "spell" not in rows:
                    rows["spell"] = _rows("spell")
                for name in _spell_lists(rows["spell"]):
                    add(_url(kap, sek, slug(name)), f"Seznam kouzel: {name}", context,
                        alias=f"Spell List: {name}")
            kind, vyber = _section_rules(s)
            if not kind:
                continue
            if kind not in rows:
                rows[kind] = _rows(kind)
            dictionary = dictionaries.get("monster" if kind == "monster" else "rules", {})
            for key, name, data in rows[kind]:
                if (kind, key) not in seen and _matches(kind, name, data, vyber):
                    seen.add((kind, key))
                    add(_url(kap, sek, "i-" + key), name, f"{context} · {s['nazev']}", _search_text(data, dictionary))

    for key, name, data in rows.get("item", []):
        if not data.get("vlastni") and name in ITEM_ALIASES and ("item", key) not in seen:
            title, alias = ITEM_ALIASES[name]
            add("/katalog/predmety#" + quote(key, safe=""), title, "Katalog · Magické předměty", name, alias)

    results = [r for _, r in sorted(matches, key=lambda match: -match[0])]
    return {"items": results[offset:offset + 25], "total": len(results)}


def _glos_link(html_text: str) -> str:
    pairs = sorted({(n, "#srd-glosar-" + k.replace(" ", "_")) for k, n, d in _rows("glossary")
                    if (_glossary_tag(n, d) in GLOS_LINK or n in GLOS_EXTRA)}, key=lambda p: -len(p[0]))
    html_text = render.autolink(html_text, pairs)
    return re.sub(r'<a href="#srd-glosar-([^"]+)" class="ghost" title="[^"]*">',
                  lambda m: f'<a href="#srd-glosar-{m.group(1)}" class="pr-ref" data-srd="glosar:{m.group(1)}">', html_text)


def _toc(html_text: str) -> list[dict]:
    return [{"id": m.group(1), "title": re.sub(r"<[^>]+>|¶|&para;", "", m.group(2)).strip()}
            for m in re.finditer(r'<h3 id="([^"]+)"[^>]*>(.*?)</h3>', html_text, re.S)]


def _trida_html(key: str, lang: str) -> str:
    r = _row("class", key)
    if not r:
        return ""
    _, name, d = r
    if d.get("index_knihy"):
        return detail_html("class", d, lang)
    core = d.get("core") if isinstance(d.get("core"), dict) else {}
    out = ""
    if core:
        out += f"<table class='pr-core'><caption>Core {esc(name)} Traits</caption><tbody>" + "".join(
            f"<tr><th>{esc(k)}</th><td>{esc(_tr(str(v), lang))}</td></tr>" for k, v in core.items()) + "</tbody></table>"
    tab = d.get("tabulka") if isinstance(d.get("tabulka"), dict) else {}
    if tab:
        cols: list[str] = []
        for row in tab.values():
            for c in (row or {}):
                if c not in cols:
                    cols.append(c)
        lv = sorted(tab, key=_num)
        out += (f"<table class='pr-level'><caption>{esc(name)} Features</caption><thead><tr><th>Level</th>"
                + "".join(f"<th>{esc(c)}</th>" for c in cols) + "</tr></thead><tbody>"
                + "".join("<tr><td>" + esc(l) + "</td>" + "".join(f"<td>{esc((tab[l] or {}).get(c, '—'))}</td>" for c in cols) + "</tr>" for l in lv)
                + "</tbody></table>")
    out += f"<h2>{'Schopnosti povolání' if lang == 'cs' else 'Class Features'}</h2>"
    out += _postup(name, tab, d.get("rysy"), lang) if tab else _rysy(d.get("rysy"), lang, uroven=True)
    mc = _multiclass().get(key)
    if mc:
        out += f"<h2>{'Multiclass' if lang == 'en' else 'Jako multiclass postava'}</h2>" + "".join(f"<p>{esc(x)}</p>" for x in mc)
    if key in _spell_lists(_rows("spell")):
        label = "Spell list" if lang == "en" else "Seznam kouzel"
        out = _related(_url("kouzla", "seznamy", slug(key)), f"{label}: {name}") + out
    return out


def _norm(s: str) -> str:
    return re.sub(r"[’'`]", "'", str(s)).strip().lower()


_SPLIT_FEAT = re.compile(r",(?![^(]*\))")
GENERIC = {"subclass feature": "Schopnost subclassu – viz subclass níže.",
           "ability score improvement": "Ability Score Improvement feat nebo jiný feat, pro který splňuješ předpoklady.",
           "epic boon": "Epic Boon feat nebo jiný feat, pro který splňuješ předpoklady."}


def _postup(name: str, tab: dict, rysy, lang: str) -> str:
    """Úrovně 1–20: každá položka sloupce Features z tabulky; plný text u první úrovně, jinak odkaz."""
    rysy = rysy if isinstance(rysy, dict) else {}
    items = {n: (v if isinstance(v, dict) else {"text": v}) for n, v in rysy.items()}
    by_norm = {_norm(n): n for n in items}
    fcol = next((c for c in ("Class Features", "Features") if any(c in (r or {}) for r in tab.values())), None)
    first: dict[str, int] = {}
    lvl = "Úroveň" if lang == "cs" else "Level"
    out = ""

    def strip_par(x):
        return _norm(re.sub(r"\s*\(.*?\)\s*$", "", x))

    def find(f, lv=None):
        """Rys k položce tabulky; u opakovaného názvu (Improved Brutal Strike 13/17) přednost má rys té úrovně."""
        nf, base = _norm(f), strip_par(f)
        cands = [n for n in items if _norm(n) in (nf, base) or strip_par(n) in (nf, base)]
        if not cands:
            cands = [n for n in items if strip_par(n).startswith(base) or base.startswith(strip_par(n))]
        if lv is not None:
            same = [n for n in cands if str(items[n].get("uroven")) == str(lv) and n not in first]
            if same:
                return same[0]
        fresh = [n for n in cands if n not in first]
        return (fresh or cands or [None])[0] if lv is None else (cands[0] if cands else None)

    for lv in sorted(tab, key=_num):
        row = tab[lv] or {}
        names = [x.strip() for x in _SPLIT_FEAT.split(str(row.get(fcol, "") if fcol else "")) if x.strip()]
        try:
            lv_i = int(lv)
        except ValueError:
            lv_i = 0
        extra = [n for n, v in items.items() if str(v.get("uroven")) == str(lv) and n not in first
                 and not any(find(x, lv) == n for x in names)]
        body = ""
        for f in names + extra:
            if f in ("-", "—", "–"):
                continue
            r = find(f, lv)
            if r and r not in first:
                first[r] = lv_i
                title = f if "(" in f else re.sub(r"\s*\(Level \d+\)$", "", r)
                body += f'<h4>{esc(title)}</h4>' + txt(items[r].get("text", ""), lang)
            elif r:
                ref = f"viz {lvl.lower()} {first[r]}" if lang == "cs" else f"see level {first[r]}"
                body += f'<p class="pr-lvref"><b>{esc(f)}</b> – {ref}.</p>'
            else:
                g = GENERIC.get(strip_par(f)) or (GENERIC["subclass feature"] if strip_par(f).endswith("subclass") else None)
                note = (g if lang == "cs" else "") if g else ""
                body += f'<p class="pr-lvref"><b>{esc(f)}</b>{" – " + esc(note) if note else ""}</p>'
        if not body:
            body = f'<p class="pr-lvref">{"Žádná nová schopnost – viz tabulka výše." if lang == "cs" else "No new features – see the table above."}</p>'
        out += f'<h3 id="uroven-{esc(lv)}">{lvl} {esc(lv)}</h3>' + body
    # rysy s úrovní mimo tabulku (nebo bez úrovně)
    rest = [n for n in items if n not in first]
    if rest:
        out += f"<h3 id=\"dalsi\">{'Další schopnosti' if lang == 'cs' else 'Other Features'}</h3>" + "".join(
            f'<h4>{esc(n)}</h4>' + txt(items[n].get("text", ""), lang) for n in rest)
    return out


@lru_cache(None)
def _multiclass() -> dict:
    return {k: v for k, v in _j(A / "srd" / "multiclass.json", {}).items() if not k.startswith("_")}


ABS = {"Strength": "STR", "Dexterity": "DEX", "Constitution": "CON", "Intelligence": "INT", "Wisdom": "WIS", "Charisma": "CHA"}


def primarni(cl: dict) -> tuple[list[str], str]:
    """Primary Ability → (atributy, 'all'|'any'); 'Dexterity and Wisdom' = obě, 'Strength or Dexterity' = jedna."""
    p = cl.get("primarni_atribut")
    if isinstance(p, list) and p:
        return [str(x) for x in p], "any"
    if isinstance(p, str) and p in ABS.values():
        return [p], "any"
    t = str((cl.get("core") or {}).get("Primary Ability", ""))
    ab = [ABS[w] for w in re.findall(r"[A-Z][a-z]+", t) if w in ABS]
    return ab, ("all" if " and " in t else "any")


def prereq_ok(cl: dict, atributy: dict):
    ab, mode = primarni(cl)
    if not ab:
        return None
    vals = [int(atributy.get(a) or 0) >= 13 for a in ab]
    return all(vals) if mode == "all" else any(vals)


CASTER = {"Bard": 1, "Cleric": 1, "Druid": 1, "Sorcerer": 1, "Wizard": 1, "Paladin": 0.5, "Ranger": 0.5, "Artificer": 0.5}
THIRD = {"Eldritch Knight", "Arcane Trickster"}
# cantripy third-casterů jsou jen v textu rysu: (základ, od úrovně 10)
THIRD_CANTRIPS = {"Eldritch Knight": (2, 3), "Arcane Trickster": (3, 4)}
SLOT_COLS = ["1st", "2nd", "3rd"] + [f"{i}th" for i in range(4, 10)]


def _int0(v) -> int:
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return 0


def text_tables(t: str) -> list[tuple[list[str], list[list[str]]]]:
    """Tabulky v textu rysů (' | buňka' po řádcích): hlavička do první číselné buňky, pak řádky."""
    out, cur = [], []
    for line in str(t or "").split("\n") + [""]:
        st = line.strip()
        if st.startswith("|"):
            cur.append(st[1:].strip())
            continue
        if cur:
            k = next((i for i, c in enumerate(cur) if re.fullmatch(r"\d+", c)), None)
            if k:
                head, body = cur[:k], cur[k:]
                out.append((head, [body[i:i + k] for i in range(0, len(body), k) if len(body[i:i + k]) == k]))
            cur = []
    return out


def _spell_index() -> dict[str, dict[int, list[dict]]]:
    by: dict[str, dict[int, list[dict]]] = {}
    for key, name, d in _rows("spell"):
        for t in _split(d.get("tridy")):
            by.setdefault(t, {}).setdefault(_int0(d.get("uroven")), []).append({"key": key, "name": name})
    for lv in by.values():
        for x in lv.values():
            x.sort(key=lambda s: s["name"])
    return by


def _vzdy_ze_subclassu(sub: dict, lv: int) -> list[dict]:
    """'X Spells' tabulky subclassu (úroveň → kouzla), do úrovně postavy v povolání."""
    out = []
    for n, r in (sub.get("rysy") or {}).items():
        if not isinstance(r, dict):
            continue
        for head, rows in text_tables(r.get("text", "")):
            if len(head) == 2 and "spell" in head[1].lower():
                for row in rows:
                    if _int0(row[0]) <= lv:
                        out.append({"uroven": _int0(row[0]), "zdroj": n,
                                    "kouzla": [x.strip() for x in row[1].split(",") if x.strip()]})
    return out


def _kouzla_trida(t: dict, cl: dict, sub: dict, eng: dict, pb: int, mods: dict, idx: dict) -> dict | None:
    tn, lv, sn = t["trida"], t["uroven"], t.get("podtrida") or ""
    row = (cl.get("tabulka") or {}).get(str(lv)) or {}
    seznam, typ = tn, "spellcasting"
    if "Slot Level" in row:
        typ = "pact"
        cantrips, pripravena = _int0(row.get("Cantrips")), _int0(row.get("Prepared Spells"))
        sloty = [0] * 9
        max_lv = _int0(row.get("Slot Level"))
    elif "Prepared Spells" in row or "Cantrips" in row:
        cantrips, pripravena = _int0(row.get("Cantrips")), _int0(row.get("Prepared Spells"))
        sloty = [_int0(row.get(c)) for c in SLOT_COLS]
        max_lv = max([i + 1 for i, n in enumerate(sloty) if n] or [0])
    elif sn in THIRD and lv >= 3:
        typ, seznam = "third", "Wizard"
        tab = next((rows for head, rows in text_tables(((sub.get("rysy") or {}).get("Spellcasting") or {}).get("text", ""))
                    if "Prepared Spells" in head), [])
        r3 = next((r for r in tab if _int0(r[0]) == lv), None)
        if not r3:
            return None
        base, at10 = THIRD_CANTRIPS[sn]
        cantrips, pripravena = (at10 if lv >= 10 else base), _int0(r3[1])
        sloty = [_int0(x) for x in r3[2:]] + [0] * (9 - len(r3[2:]))
        max_lv = max([i + 1 for i, n in enumerate(sloty) if n] or [0])
    else:
        return None
    ab = (eng or {}).get("atribut") or {"Warlock": "CHA", "Sorcerer": "CHA", "Bard": "CHA", "Paladin": "CHA", "Cleric": "WIS",
                                        "Druid": "WIS", "Ranger": "WIS", "Wizard": "INT", "Artificer": "INT"}.get(tn, "INT")
    arcanum = []
    if tn == "Warlock":
        for l in range(1, lv + 1):
            m = re.search(r"Mystic Arcanum \(Level (\d) Spell\)", str(((cl.get("tabulka") or {}).get(str(l)) or {}).get("Class Features", "")))
            if m:
                arcanum.append(int(m.group(1)))
    vzdy = _vzdy_ze_subclassu(sub, lv) if sub else []
    eng_vzdy = [k for k in (eng or {}).get("vzdy_pripravena") or [] if not any(k in v["kouzla"] for v in vzdy)]
    if eng_vzdy:
        vzdy.append({"uroven": None, "zdroj": f"{tn}: schopnosti povolání", "kouzla": eng_vzdy})
    L = idx.get(seznam, {})
    vyber = {"0": L.get(0, []) if cantrips else []}
    for l in range(1, max_lv + 1):
        vyber[str(l)] = L.get(l, [])
    return {"trida": tn, "podtrida": sn, "typ": typ, "seznam": seznam, "uroven_tridy": lv,
            "atribut": ab, "dc": (eng or {}).get("dc") or 8 + pb + mods.get(ab, 0),
            "atk": (eng or {}).get("atk") or pb + mods.get(ab, 0),
            "cantrips": cantrips, "pripravena": pripravena, "max_uroven": max_lv, "vlastni_sloty": sloty,
            "arcanum": arcanum, "arcanum_vyber": {str(a): L.get(a, []) for a in arcanum},
            "vzdy": vzdy, "vyber": vyber}


def kalkulacka(data: dict) -> dict:
    """Multiclass kalkulačka: druh + třídy/úrovně (+ atributy) → co postava má (engine charsheet.compute)."""
    from . import charsheet
    import math
    tridy = [t for t in (data.get("tridy") or []) if t.get("trida")]
    atributy = {a: int((data.get("atributy") or {}).get(a) or 10) for a in ABS.values()}
    chyby = []
    if not tridy:
        chyby.append("Vyber alespoň jedno povolání.")
    if len({t["trida"] for t in tridy}) != len(tridy):
        chyby.append("Každé povolání uveď jen jednou.")
    celkem = sum(max(1, int(t.get("uroven") or 1)) for t in tridy)
    if celkem > 20:
        chyby.append(f"Součet úrovní je {celkem}; maximum je 20.")
    rows = {k: d for k, _, d in _rows("class") if not d.get("index_knihy")}
    for t in tridy:
        if t["trida"] not in rows:
            chyby.append(f"Neznámé povolání: {t['trida']}.")
    if chyby:
        return {"chyby": chyby}
    tridy = [{"trida": t["trida"], "uroven": max(1, int(t.get("uroven") or 1)),
              **({"podtrida": t["podtrida"]} if t.get("podtrida") else {})} for t in tridy]
    druh = data.get("druh") or ""
    r = charsheet.compute({"jmeno": "Kalkulačka", "druh": druh, "tridy": tridy, "atributy": atributy})

    prereq = []
    if len(tridy) > 1:
        for t in tridy:
            ab, mode = primarni(rows[t["trida"]])
            prereq.append({"trida": t["trida"], "atributy": ab, "rezim": mode,
                           "splneno": prereq_ok(rows[t["trida"]], atributy)})
    zdatnosti = []
    for i, t in enumerate(tridy):
        core = rows[t["trida"]].get("core") or {}
        if i == 0:
            zdatnosti.append({"trida": t["trida"], "typ": "výchozí povolání", "polozky": [
                f"{k}: {v}" for k, v in core.items()
                if k in ("Saving Throw Proficiencies", "Skill Proficiencies", "Weapon Proficiencies", "Tool Proficiencies", "Armor Training")]})
        else:
            zdatnosti.append({"trida": t["trida"], "typ": "multiclass",
                              "polozky": _multiclass().get(t["trida"]) or ["Pravidla multiclassu pro toto povolání nejsou v SRD; viz popis povolání."]})
    plne = sum(t["uroven"] for t in tridy if CASTER.get(t["trida"]) == 1)
    pul = sum(math.ceil(t["uroven"] / 2) for t in tridy if CASTER.get(t["trida"]) == 0.5)
    tretina = sum(t["uroven"] // 3 for t in tridy if t.get("podtrida") in THIRD)
    features = [{"zdroj": f.get("zdroj"), "uroven": f.get("uroven"), "nazev": f.get("nazev")} for f in r.get("features") or []]
    idx = _spell_index()
    subs = {k: d for k, _, d in _rows("subclass")}
    eng_by = {k["trida"].split(" (")[0]: k for k in r.get("kouzleni") or []}
    kouzla = [x for x in (_kouzla_trida(t, rows[t["trida"]], subs.get(t.get("podtrida") or "") or {},
                                        eng_by.get(t["trida"]), r.get("pb") or 2, r.get("mods") or {}, idx) for t in tridy) if x]
    sloty = list(r.get("slots") or []) + [0] * (9 - len(r.get("slots") or []))
    kouzelnici = [k for k in kouzla if k["typ"] != "pact"]
    if len(kouzelnici) == 1:
        sloty = kouzelnici[0]["vlastni_sloty"]
    poznamky = []
    if sum(1 for f in features if str(f.get("nazev", "")).startswith("Extra Attack")) > 1:
        poznamky.append("Extra Attack z více povolání se nesčítá (max. 2 útoky, pokud schopnost neříká jinak).")
    if sum(1 for f in features if f.get("nazev") == "Unarmored Defense") > 1:
        poznamky.append("Unarmored Defense z více povolání: použij jen jeden výpočet AC.")
    return {
        "uroven": r.get("lvl"), "pb": r.get("pb"), "hp": r.get("hp"), "kostky": r.get("dice"),
        "ac": r.get("ac"), "iniciativa": r.get("init"), "rychlost": r.get("speed"), "rychlosti": r.get("rychlosti"),
        "zachrany_zdatnost": r.get("save_prof"), "zachrany": r.get("saves"), "trenink": r.get("train"),
        "utoky_za_akci": r.get("utoky_za_akci"), "overview": r.get("overview"),
        "kouzelnicka_uroven": plne + pul + tretina if len(kouzelnici) > 1 else None, "sloty": sloty, "pact": r.get("pact"),
        "kouzla": kouzla,
        "kouzleni": r.get("kouzleni"), "zdroje": r.get("zdroje"), "res": r.get("res"),
        "features": features, "species_rysy": [x.get("nazev") for x in r.get("species_rysy") or []],
        "prerekvizity": prereq, "zdatnosti": zdatnosti, "poznamky": poznamky,
        "chybejici_volby": r.get("chybejici_volby"), "atributy": atributy, "mods": r.get("mods"),
    }


def _spell_lists(rows: list[tuple[str, str, dict]]) -> dict[str, dict[int, list[tuple[str, str]]]]:
    by: dict[str, dict[int, list[tuple[str, str]]]] = {}
    for key, name, d in rows:
        try:
            level = int(d.get("uroven") or 0)
        except (TypeError, ValueError, OverflowError):
            continue
        for t in _split(d.get("tridy")):
            by.setdefault(t, {}).setdefault(level, []).append((key, name))
    return by


def _seznamy_kouzel(by: dict[str, dict[int, list[tuple[str, str]]]]) -> str:
    out = ""
    for t in by:
        out += f'<h3 id="{slug(t)}">{esc(t)}</h3>'
        for lv in sorted(by[t]):
            links = ", ".join(f'<a href="{_url("kouzla", "popisy", "i-" + k)}">{esc(n)}</a>' for k, n in sorted(by[t][lv], key=lambda x: x[1]))
            out += f"<p><b>{'Cantrips' if lv == 0 else f'Level {lv}'}:</b> {links}</p>"
    return out


def sekce(kap_id: str, sek_id: str, lang: str = "cs", legacy: bool = False) -> dict | None:
    st = struktura(legacy)
    flat = [(k, s) for k in st for s in ([_PREHLED_TRID, *k["sekce"]] if k["id"] == "povolani" else k["sekce"])]
    idx = next((i for i, (k, s) in enumerate(flat) if k["id"] == kap_id and s["id"] == sek_id), None)
    if idx is None:
        return None
    k, s = flat[idx]
    ref = lambda i: ({"kap": flat[i][0]["id"], "sek": flat[i][1]["id"], "nazev": flat[i][1]["nazev"]}
                     if 0 <= i < len(flat) else None)
    out = {"kapitola": _kap_head(k), "sekce": {x: s.get(x) for x in ("id", "nazev", "en", "typ", "zdroj", "treti_strana")},
           "prev": ref(idx - 1), "next": ref(idx + 1), "html": "", "toc": []}
    typ = s["typ"]
    if s.get("md"):
        out["html"] = render.render_markdown("README.md", s.get("md", ""))
    if typ == "odkaz":
        out["stranka_url"] = render.page_url(s["stranka"])
    elif typ == "kapitola_cast":
        out["html"] = _glos_link(render.render_markdown(f"web/assets/srd/kapitoly/{s['soubor']}.md", s["body"]))
    elif typ == "trida":
        out["html"] = _trida_html(s["trida"], lang)
        if not s["index_knihy"]:
            out["akce"] = {"trida": s["trida"]}
    elif typ == "glosar":
        rows = {n: (key, d) for key, n, d in _rows("glossary")}
        label = "Rules Glossary" if lang == "en" else "Glosář pravidel"
        for h in s.get("hesla", []):
            if h in rows:
                key, d = rows[h]
                out["html"] += (f'<h3 id="{slug(h)}">{esc(h)}</h3>'
                                + detail_html("glossary", {**d, "stitek": ""}, lang)
                                + _related(_url("glosar", "glosar", "i-" + key), f"{label}: {h}"))
    elif typ == "seznamy_kouzel":
        lists = _spell_lists(_rows("spell"))
        order = {key: index for index, (key, _, _) in enumerate(_tridy())}
        lists = dict(sorted(lists.items(), key=lambda x: (order.get(x[0], len(order)), x[0])))
        out["html"] = _seznamy_kouzel(lists)
        out["skupiny"] = [{"id": slug(name), "nazev": name, "klice": [key for level in levels.values() for key, _ in level]}
                         for name, levels in lists.items()]
    kind, vyber = _section_rules(s)
    if typ == "seznam_trid":
        kind = "class"
    elif typ == "seznamy_kouzel":
        kind = "spell"
    if kind:
        out["polozky"] = polozky(kind, vyber)
        out["filtry"] = _filtry(out["polozky"], ["zdroj"] if typ == "trida" else s.get("filtry") or [])
    elif typ == "legacy":
        out["polozky"] = [p for kind in s["rules"] for p in polozky(
            kind, {"kniha": [tcoe_pdf.BOOK], "oddil": [sek_id]}, legacy=True)]
        out["filtry"] = []
    out["toc"] = _toc(out["html"])
    return out


def charsheet_slots(trida: str, uroven: int) -> list[int]:
    """Sloty z enginu karty postavy (pro kontrolu proti tabulkám v testech)."""
    from . import charsheet
    return charsheet.compute({"tridy": [{"trida": trida, "uroven": uroven}], "atributy": {}}).get("slots") or []
