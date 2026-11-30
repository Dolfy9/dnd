import json
from functools import lru_cache

from .config import ROOT

FILES = {"monster": "bestiar", "item": "predmety"}


def name_key(name: str) -> str:
    return " ".join(name.casefold().replace("’", "'").split())


@lru_cache(maxsize=2)
def entries(kind: str) -> tuple[dict, ...]:
    if kind not in FILES:
        return ()
    path = ROOT / "web/assets/index2024" / f"{FILES[kind]}.json"
    return tuple(json.loads(path.read_text(encoding="utf-8")))
