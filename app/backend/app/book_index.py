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
    return tuple(json.loads(path.read_text(encoding="utf-8")))


def rows(kind: str):
    for facts in entries(kind):
        name = facts["nazev"]
        data = {**facts, "index_knihy": True}
        if kind == "class":
            data["treti_strana"] = facts["kategorie"] in ("Partnerské", "Třetí strany")
        yield name, name, data
