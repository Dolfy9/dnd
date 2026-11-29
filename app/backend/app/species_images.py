from pathlib import Path
from urllib.parse import quote

from .config import ROOT


def species_images(path: str) -> dict:
    stem = Path(path).stem
    base = ROOT / "13_Druhy" / "obrazky"
    candidates = [base / f"{stem}.webp"] + [base / "sada" / f"{stem}_{n}.webp" for n in range(1, 4)]
    images, thumbnails = [], []
    for image in candidates:
        if not image.is_file():
            continue
        thumb = image.with_suffix(".thumb.webp")
        images.append("/repo/" + quote(image.relative_to(ROOT).as_posix()))
        preview = thumb if thumb.is_file() and thumb.stat().st_mtime_ns >= image.stat().st_mtime_ns else image
        thumbnails.append("/repo/" + quote(preview.relative_to(ROOT).as_posix()))
    return {"obrazky": images, "nahledy": thumbnails}
