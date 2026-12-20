#!/usr/bin/env python3
"""Import battle tokenu (kruhove PNG s alfou) do 11_Mapy/bojove/zetony jako Zeton_<Nazev>[_<N>].webp.

Pouziti: python3 tools/zetony_import.py <zdroj> [<zdroj> ...] [--clean]
Zdroj = slozka s podslozkami (species/skupiny). Slozka s cislovanymi soubory (variant1.png, 01.png)
-> Zeton_<Slozka>_<N>.webp, ostatni soubory -> Zeton_<Soubor>.webp. Podslozky 'qa', 'species',
zacinajici '_' se preskoci. Zabudovany ornamentalni ramecek se odriznul, mince v aplikaci ma vlastni.
Vyzaduje Pillow.
"""
import re, sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "11_Mapy" / "bojove" / "zetony"
SKIP = {"qa", "species"}
RENAME = {"mindflayer": "Mind Flayer", "red-dragon": "Red Dragon", "bear": "Brown Bear", "eagle": "Giant Eagle",
          "rat": "Giant Rat", "spider": "Giant Spider", "dwarf": "Dwarf", "gelatinous-cube": "Gelatinous Cube",
          "displacer-beast": "Displacer Beast", "green-hag": "Green Hag", "giant-frog": "Giant Frog",
          "giant-bat": "Giant Bat", "mastiff": "Mastiff", "viper": "Viper"}
CROP = 0.80
SIZE = 256


def label(stem: str) -> str:
    return RENAME.get(stem.lower()) or re.sub(r"[-_]+", " ", stem).title()


def convert(src: Path, dest: Path):
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    side = round(min(w, h) * CROP)
    left, top = (w - side) // 2, (h - side) // 2
    im = im.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
    mask = Image.new("L", (SIZE * 4, SIZE * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, SIZE * 4 - 1, SIZE * 4 - 1), fill=255)
    im.putalpha(Image.composite(im.getchannel("A"), Image.new("L", (SIZE, SIZE), 0), mask.resize((SIZE, SIZE), Image.LANCZOS)))
    im.save(dest, "WEBP", quality=92, method=6)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    if "--clean" in sys.argv:
        for f in OUT.glob("Zeton_*.webp"):
            f.unlink()
    count = 0
    for source in map(Path, args):
        for sub in sorted(p for p in source.iterdir() if p.is_dir() and p.name not in SKIP and not p.name.startswith("_")):
            pngs = sorted(sub.glob("*.png"))
            numbered = pngs and all(re.search(r"\d+$", p.stem) for p in pngs)
            for p in pngs:
                if numbered:
                    name = f"{label(sub.name)}_{int(re.search(r'(\d+)$', p.stem).group(1))}"
                else:
                    name = label(p.stem)
                convert(p, OUT / f"Zeton_{name.replace(' ', '_')}.webp")
                count += 1
    print(f"hotovo: {count} zetonu -> {OUT}")


if __name__ == "__main__":
    main()
