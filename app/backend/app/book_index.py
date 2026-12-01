import json
from functools import lru_cache

from .config import ROOT

FILES = {"monster": "bestiar", "item": "predmety", "class": "povolani"}


def name_key(name: str) -> str:
    return " ".join(name.casefold().replace("’", "'").split())


@lru_cache(maxsize=len(FILES))
def entries(kind: str) -> tuple[dict, ...]:
    if kind not in FILES:
        return ()
    path = ROOT / "web/assets/index2024" / f"{FILES[kind]}.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    if kind == "item":
        for filename in ("predmety-doplnky.json", "predmety-knihy.json"):
            rows.extend(json.loads(path.with_name(filename).read_text(encoding="utf-8")))
    if kind == "class":
        details = json.loads(path.with_name("povolani-detaily.json").read_text(encoding="utf-8"))
        features = json.loads(path.with_name("povolani-schopnosti.json").read_text(encoding="utf-8"))
        for row in rows:
            name = row["nazev"]
            detail = details[name]
            row.update({**detail, "core": {**row.get("core", {}), **detail.get("core", {})}})
            if name in features:
                row["schopnosti_index"] = features[name]
    return tuple(rows)


def rows(kind: str, *, include_features: bool = True):
    for facts in entries(kind):
        name = facts["nazev"]
        data = {**facts, "index_knihy": True}
        if not include_features:
            data.pop("schopnosti_index", None)
        if kind == "class":
            data["treti_strana"] = facts["kategorie"] in ("Partnerské", "Třetí strany")
        yield name, name, data
