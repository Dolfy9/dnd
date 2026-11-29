"""Bezešvá horní plocha kamenných zdí z autorské předlohy gen13."""
import argparse
import json
from pathlib import Path

from PIL import Image

from import_gen13_floors import MAPS, seamless, write_json


def import_wall(source):
    path = source/"tex_wall_top.png"
    if not path.is_file():
        raise ValueError("Chybí zdroj: tex_wall_top.png")
    image = seamless(Image.open(path).convert("RGB"))
    target = MAPS/"bojove/textury/kat-wall-top.webp"
    catalog = MAPS/"bojove/textury/textury.json"
    textures = json.loads(catalog.read_text())
    entry = dict(id="kat-wall-top", nazev="Opracované zdivo katakomb", src=str(target.relative_to(MAPS)), cells=4)
    textures["textury"] = [t for t in textures["textury"] if t["id"]!=entry["id"]]+[entry]
    image.save(target, "WEBP", lossless=True, method=6)
    write_json(catalog, textures)


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    import_wall(parser.parse_args().source)
