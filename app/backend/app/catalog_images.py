import re
import unicodedata
from pathlib import Path
from urllib.parse import quote

from .config import ROOT
from .ingest.markdown import split_front, strip_dm
from .species_images import species_images

_IMAGE = re.compile(r'!\[[^\]]*\]\((obrazky/[^)]+)\)|<img\b[^>]*\bsrc="(obrazky/[^"]+)"', re.I)
_EXTENSIONS = {".webp", ".png", ".jpg", ".jpeg", ".svg", ".gif"}


def _image_url(path: Path) -> str | None:
    path = path.resolve()
    if ROOT in path.parents and "prilohy" not in path.parts and path.suffix.lower() in _EXTENSIONS and path.is_file():
        return "/repo/" + quote(path.relative_to(ROOT).as_posix())
    return None


def page_images(path: str) -> list[str]:
    page = (ROOT / path).resolve()
    if ROOT not in page.parents:
        return []
    try:
        _, body, _ = split_front(page.read_text(encoding="utf-8"))
    except (OSError, UnicodeError):
        return []
    player, _ = strip_dm(body)
    return list(dict.fromkeys(url for md, html in _IMAGE.findall(player) if (url := _image_url(page.parent / (md or html)))))


def rule_images(kind: str, key: str, data: dict) -> list[str]:
    path = data.get("stranka")
    if kind == "species":
        stem = re.sub(r"[^\w]+", "_", key).strip("_")
        return species_images(path or f"Druh_{stem}.md")["nahledy"]
    if kind == "class":
        stem = Path(path).stem if path else f"Povolani_{key.replace(' ', '_')}"
        url = _image_url(ROOT / "14_Povolani" / "obrazky" / f"{stem}.webp")
        if url:
            return [url]
    if (kind == "monster" or (kind == "item" and data.get("index_knihy"))) and not data.get("vlastni"):
        name = unicodedata.normalize("NFKD", key).encode("ascii", "ignore").decode()
        stem = re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_")
        directory, prefix = ("bestiar", "Netvor") if kind == "monster" else ("predmety", "Predmet")
        url = _image_url(ROOT / "web/assets/srd/obrazky" / directory / f"{prefix}_{stem}.webp")
        if url:
            return [url]
        art = data.get("ilustrace")
        if kind == "item" and art in ("karty", "relikvie"):
            url = _image_url(ROOT / "web/assets/index2024" / f"{art}.svg")
            return [url] if url else []
    return page_images(path) if path else []
