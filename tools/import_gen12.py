"""Import katakomb: čisté výřezy, odvozené varianty, zhasnuté zdroje a lokální FX."""
import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

from import_gen10 import MAPS, ROOT, sprite_profile, write_json
from import_gen11 import despill, variants
from mapa_assety import key_magenta, repair_texture

CUTOUTS = {
    "ossuary_wall": ("Kostnicová stěna s nikami", 4, 1.2, 2.8),
    "sarcophagus_open": ("Otevřený sarkofág", 1.6, 3, 1),
    "sarcophagus_lid_broken": ("Rozlomené víko sarkofágu", 2, 2.5, .25),
    "burial_alcove_coffin": ("Pohřební výklenek s rakví", 2, 3, 2.4),
    "skull_candles": ("Lebky se stékajícím voskem", 1, 1, .4),
    "cave_in_rubble": ("Zával pohřební síně", 5, 4, 2),
    "brazier_green": ("Zelená spektrální žárovnice", 1.1, 1.1, 1),
    "portcullis": ("Železná padací mříž", 2, .8, 2.5),
    "necro_altar": ("Nekromantův oltář", 3, 3, 1.2),
}
FX = {"fx_spirit_wisps": ("Bloudící duše", "duse", 4, 3),
      "fx_ground_mist": ("Přízemní kryptová mlha", "mlha", 7, 4),
      "fx_dust_shaft": ("Prach v paprsku", "prach", 4, 6)}
TEXTURES = {"tex_ossuary_floor": "Zaprášené kostnicové desky",
            "tex_catacomb_masonry": "Staré katakombové zdivo"}


def slug(name):
    return "kat-" + name.removeprefix("tex_").removeprefix("fx_").replace("_", "-")


def extinguish(image, name):
    rgba = np.array(image)
    rgb = rgba[:, :, :3].copy()
    if name == "brazier_green":
        base = ImageEnhance.Color(Image.fromarray(rgb)).enhance(.12)
        base = ImageEnhance.Brightness(base).enhance(.6)
        with Image.open(MAPS / "bojove/assets/Světla/brasier-vyp.webp") as donor:
            coals = donor.convert("RGB").crop((90,90,422,422)).resize(image.size, Image.Resampling.LANCZOS)
        mask = Image.new("L", image.size)
        ImageDraw.Draw(mask).ellipse((image.width*.2,image.height*.17,image.width*.8,image.height*.76),fill=255)
        rgb = np.asarray(Image.composite(coals,base,mask.filter(ImageFilter.GaussianBlur(image.width*.02))))
    else:
        mask = np.zeros(rgba.shape[:2], np.uint8)
        for x, y in [(.275, .055), (.76, .16), (.51, .32), (.21, .54), (.76, .60)]:
            cv2.ellipse(mask, (round(x*image.width), round(y*image.height)),
                        (round(image.width*.022), round(image.height*.045)), 0, 0, 360, 255, -1)
        rgb = cv2.inpaint(rgb, mask, 5, cv2.INPAINT_TELEA)
        rgb = np.array(ImageEnhance.Brightness(Image.fromarray(rgb)).enhance(.82))
    rgba[:, :, :3] = rgb
    return despill(Image.fromarray(rgba))


def seamless(image):
    a = np.asarray(repair_texture(image)).copy()
    for i in range(12):
        weight = (12-i)/24
        left, right = a[:, i].astype(float), a[:, -1-i].astype(float)
        a[:, i] = left*(1-weight)+right*weight
        a[:, -1-i] = right*(1-weight)+left*weight
        top, bottom = a[i].astype(float), a[-1-i].astype(float)
        a[i] = top*(1-weight)+bottom*weight
        a[-1-i] = bottom*(1-weight)+top*weight
    a[:, -1] = a[:, 0]
    a[-1] = a[0]
    return Image.fromarray(a)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    source = parser.parse_args().source
    names = [*CUTOUTS, *TEXTURES, *FX]
    missing = [n for n in names if not (source / (n+".png")).is_file()]
    if missing:
        raise ValueError("Chybí zdrojové obrázky: " + ", ".join(missing))
    folder = MAPS / "bojove/assets/Katakomby"
    (folder / "varianty").mkdir(parents=True, exist_ok=True)
    manifest = json.loads((MAPS / "bojove/assets/assety.json").read_text())
    profiles = json.loads((MAPS / "bojove/assets/stiny.json").read_text())
    qc = {"source": "gen12", "sprites": {}, "textures": {}}
    for name, (title, w, h, height) in CUTOUTS.items():
        with Image.open(source / (name+".png")) as original:
            keyed = key_magenta(original, aspect=original.width/original.height, size=1024)
        bbox = keyed.getchannel("A").point(lambda a: 255 if a > 32 else 0).getbbox()
        if not bbox:
            raise ValueError("Prázdný výřez: " + name)
        keyed = keyed.crop(bbox)
        keyed.thumbnail((504, 504), Image.Resampling.LANCZOS)
        keyed = ImageOps.expand(despill(keyed), border=4, fill=(0, 0, 0, 0))
        sources, hulls, ratios = [], [], []
        for i, im in enumerate(variants(keyed)):
            im = despill(im)
            target = folder / ("varianty" if i else "") / (slug(name)+(f"-v{i}" if i else "")+".webp")
            im.save(target, "WEBP", lossless=True, exact=True, method=6)
            sources.append(str(target.relative_to(MAPS)))
            outline, ratio = sprite_profile(im)
            hulls.append(outline); ratios.append(ratio)
            a = np.asarray(im, dtype=int)
            qc["sprites"][target.stem] = {"magenta_pixels": int(((np.minimum(a[:,:,0], a[:,:,2])-a[:,:,1] > 30) & (a[:,:,3] > 0)).sum()),
                "alpha_coverage": round(float((a[:,:,3] > 32).mean()), 5),
                "source_sha256": hashlib.sha256((source/(name+".png")).read_bytes()).hexdigest()}
        asset = dict(id=slug(name), nazev=title, kategorie="Katakomby", src=sources[0], varianty=sources[1:],
                     w=w, h=h, vyska=height, tags=["Katakomby", "gen12"], custom=False)
        if name in ("skull_candles", "brazier_green"):
            off = folder / (slug(name)+"-vyp.webp")
            extinguish(keyed, name).save(off, "WEBP", lossless=True, exact=True, method=6)
            asset.update(srcVyp=str(off.relative_to(MAPS)), prepinatelny=True, anim="ohen",
                         light={"bright": 5, "dim": 10, "color": "#91ff82" if name == "brazier_green" else "#ffba70", "intenzita": .65, "efekt": "zadny", "stiny": False})
        if name in ("sarcophagus_open", "cave_in_rubble", "sarcophagus_lid_broken"):
            asset.update(cover=2, difficult=True)
        manifest["assety"] = [a for a in manifest["assety"] if a["id"] != asset["id"]] + [asset]
        profiles[asset["id"]] = dict(hulls=hulls, ratios=ratios)
    for name, (title, anim, w, h) in FX.items():
        with Image.open(source/(name+".png")) as im:
            rgb = np.asarray(im.convert("RGB"), dtype=float)
        rgb = np.clip((rgb-6)*255/249, 0, 255).astype("uint8")
        im = Image.fromarray(rgb)
        im.thumbnail((768, 768), Image.Resampling.LANCZOS)
        target = folder / (slug(name)+".webp")
        im.save(target, "WEBP", quality=92, method=6)
        asset = dict(id=slug(name), nazev=title, kategorie="Katakomby", src=str(target.relative_to(MAPS)),
                     w=w, h=h, vyska=0, blocks=False, z=12, blend="screen", anim=anim, prepinatelny=True, tags=["Katakomby", "gen12"], custom=False)
        manifest["assety"] = [a for a in manifest["assety"] if a["id"] != asset["id"]] + [asset]
        profiles[asset["id"]] = dict(hulls=[[[0,0],[1,0],[1,1],[0,1]]],ratios=[round(im.width/im.height,5)])
    textures_path = MAPS / "bojove/textury/textury.json"
    textures = json.loads(textures_path.read_text())
    for name, title in TEXTURES.items():
        with Image.open(source/(name+".png")) as original:
            im = seamless(original)
        im.save(textures_path.parent / (slug(name)+".webp"), "WEBP", lossless=True, method=6)
        a = np.asarray(im, dtype=float)
        qc["textures"][slug(name)] = {"seam_x": float(abs(a[:,0]-a[:,-1]).mean()), "seam_y": float(abs(a[0]-a[-1]).mean())}
        entry = dict(id=slug(name), nazev=title, src="bojove/textury/"+slug(name)+".webp", cells=4)
        textures["textury"] = [t for t in textures["textury"] if t["id"] != entry["id"]] + [entry]
    write_json(MAPS/"bojove/assets/assety.json", manifest)
    (MAPS/"bojove/assets/stiny.json").write_text("{\n"+",\n".join(json.dumps(k)+":"+json.dumps(v,separators=(",", ":")) for k,v in profiles.items())+"\n}\n")
    write_json(textures_path, textures)
    write_json(ROOT/"tools/gen12_asset_qc.json", qc)
    print("IMPORTED", len(CUTOUTS), "cutouts × 3 variants, 2 off states,", len(FX), "FX,", len(TEXTURES), "seamless textures")


if __name__ == "__main__":
    main()
