"""Bezešvá skalní hrana a hluboká voda z autorských předloh gen13."""
import argparse
import json
from pathlib import Path

from PIL import Image

from import_gen13_floors import MAPS, seamless, write_json

TEXTURES = {
    "tex_rock_ledge": ("kat-rock-ledge", "Skalní hrana"),
    "tex_water_deep": ("kat-water-deep", "Hluboká kryptová voda"),
}


def import_terrain(source):
    for name in TEXTURES:
        if not (source/(name+".png")).is_file():
            raise ValueError("Chybí zdroj: "+name+".png")
    catalog = MAPS/"bojove/textury/textury.json"
    textures = json.loads(catalog.read_text())
    for name, (identifier, title) in TEXTURES.items():
        image = seamless(Image.open(source/(name+".png")).convert("RGB"))
        target = MAPS/("bojove/textury/"+identifier+".webp")
        image.save(target, "WEBP", lossless=True, method=6)
        entry = dict(id=identifier, nazev=title, src=str(target.relative_to(MAPS)), cells=4)
        textures["textury"] = [t for t in textures["textury"] if t["id"]!=identifier]+[entry]
    write_json(catalog, textures)


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    import_terrain(parser.parse_args().source)
