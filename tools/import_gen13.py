"""Vrchní pohledy pro katakomby; úpravy původních obtisků zůstávají v lokálních kopiích."""
import argparse
import copy
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageOps

from import_gen10 import MAPS, ROOT, sprite_profile, write_json
from import_gen11 import despill, variants
from mapa_assety import key_magenta

ASSETS = {
    "ossuary_niche_strip": ("Kostnicová nika shora", 3.2, .75, 1.8),
    "burial_alcove_top": ("Pohřební výklenek shora", 1.1, 2, .8),
    "skull_candles_top": ("Lebky s voskovicemi shora", .8, .8, .45),
    "statue_king_top": ("Královská socha shora", 1.3, 1.3, 2.4),
    "urn_top": ("Uzavřená pohřební urna shora", .65, .65, .8),
    "cobweb_grey": ("Šedá koutová pavučina", 1.4, 1.4, 0),
    "bone_scatter": ("Rozsypané pohřební kosti", 1.2, 1.2, 0),
    "rubble_scatter": ("Rozpadlé zdivo a suť", 1.5, 1.5, .3),
}
COPIES = {
    "d-kaluz": ("kat-floor-puddle", "Vsáklá vlhkost", .4, .8, "multiply"),
    "d-mech": ("kat-floor-moss", "Řídký mech ve spárách", .45, .8, "soft-light"),
    "d-prasklina": ("kat-floor-crack", "Vymletá prasklina", .2, .8, "multiply"),
    "kat-brazier-green": ("kat-muted-brazier", "Tlumená kryptová žárovnice", .25, .85, None),
    "svitici-runa": ("kat-muted-rune", "Zašlá oltářní runa", .25, .62, "screen"),
    "kat-spirit-wisps": ("kat-muted-wisps", "Bledé bloudící duše", .15, .5, "screen"),
    "kat-ground-mist": ("kat-low-mist", "Řídký přízemní opar", .15, .45, "screen"),
    "kat-dust-shaft": ("kat-low-dust", "Jemný prach v průduchu", .2, .5, "screen"),
}


def slug(name):
    return "kat-" + name.replace("_", "-")


def feather(image):
    image = image.convert("RGBA")
    yy, xx = np.mgrid[:image.height, :image.width]
    radius = np.sqrt(((xx-image.width/2)/(image.width*.5))**2 + ((yy-image.height/2)/(image.height*.5))**2)
    fade = np.clip((1-radius)/.4, 0, 1)
    fade = fade*fade*(3-2*fade)
    image.putalpha(Image.fromarray((np.asarray(image.getchannel("A"))*fade).astype("uint8")))
    return image


def extinguish(image):
    rgba = np.array(image)
    rgb = rgba[:, :, :3].astype(float)
    warm = (rgb[:, :, 0] > 150) & (rgb[:, :, 1] > 95) & (rgb[:, :, 2] < rgb[:, :, 0]*.65)
    rgb[warm] = rgb[warm].mean(axis=1)[:, None]*.42
    rgba[:, :, :3] = np.clip(rgb*.88, 0, 255).astype("uint8")
    return despill(Image.fromarray(rgba))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    source = parser.parse_args().source
    missing = [name for name in ASSETS if not (source/(name+".png")).is_file()]
    if missing:
        raise ValueError("Chybí zdroje: " + ", ".join(missing))
    folder = MAPS/"bojove/assets/Katakomby"
    manifest_path, profiles_path = MAPS/"bojove/assets/assety.json", MAPS/"bojove/assets/stiny.json"
    manifest, profiles = json.loads(manifest_path.read_text()), json.loads(profiles_path.read_text())
    assets = {a["id"]: a for a in manifest["assety"]}
    qc = {"source": "gen13", "sprites": {}}

    def save(asset, images):
        paths, hulls, ratios = [], [], []
        for i, image in enumerate(images):
            image = despill(image)
            target = folder/("varianty" if i else "")/(asset["id"]+(f"-v{i}" if i else "")+".webp")
            image.save(target, "WEBP", lossless=True, exact=True, method=6)
            paths.append(str(target.relative_to(MAPS)))
            hull, ratio = sprite_profile(image)
            hulls.append(hull); ratios.append(ratio)
            a = np.array(image, dtype=int)
            qc["sprites"][target.stem] = {"magenta_pixels": int(((np.minimum(a[:,:,0],a[:,:,2])-a[:,:,1]>30)&(a[:,:,3]>0)).sum()), "alpha_coverage": round(float((a[:,:,3]>32).mean()), 5)}
        asset.update(src=paths[0], varianty=paths[1:], tags=["Katakomby", "gen13"], custom=False)
        assets[asset["id"]] = asset
        profiles[asset["id"]] = dict(hulls=hulls, ratios=ratios)

    for name, (title, w, h, height) in ASSETS.items():
        with Image.open(source/(name+".png")) as original:
            image = key_magenta(original, aspect=original.width/original.height, size=1024)
        bounds = image.getchannel("A").point(lambda a: 255 if a>32 else 0).getbbox()
        if not bounds:
            raise ValueError("Prázdný výřez: " + name)
        image = image.crop(bounds)
        image.thumbnail((760,760), Image.Resampling.LANCZOS)
        image = ImageOps.expand(despill(image), border=4, fill=(0,0,0,0))
        asset = dict(id=slug(name), nazev=title, kategorie="Katakomby", w=w, h=h, vyska=height, blocks=False)
        choices = variants(image)
        if name in ("bone_scatter", "rubble_scatter"):
            crop = image.crop((0, 0, round(image.width*.72), round(image.height*.75)))
            crop.thumbnail(image.size, Image.Resampling.LANCZOS)
            choices[2] = ImageOps.expand(crop,border=4,fill=(0,0,0,0))
        if name == "skull_candles_top":
            choices = [image, ImageEnhance.Color(image).enhance(.82), ImageEnhance.Brightness(image).enhance(.92)]
            off = folder/(asset["id"]+"-vyp.webp")
            extinguish(image).save(off, "WEBP", lossless=True, exact=True, method=6)
            asset.update(srcVyp=str(off.relative_to(MAPS)), prepinatelny=True, anim="ohen", light=dict(bright=5,dim=9,color="#dfb481",intenzita=.65,efekt="zadny",stiny=False))
        if height == 0:
            asset["z"] = -12
        save(asset, choices)
        qc["sprites"][asset["id"]]["source_sha256"] = hashlib.sha256((source/(name+".png")).read_bytes()).hexdigest()
    for old, (new, title, saturation, brightness, blend) in COPIES.items():
        asset = copy.deepcopy(assets[old])
        asset.update(id=new, nazev=title, kategorie="Katakomby")
        def treat(path):
            with Image.open(MAPS/path) as original:
                image = original.convert("RGBA")
            image = ImageEnhance.Color(image).enhance(saturation)
            image = ImageEnhance.Brightness(image).enhance(brightness)
            return feather(image) if old.startswith("d-") else image
        images = [treat(path) for path in [asset["src"], *asset.get("varianty",[])[:2]]]
        if blend:
            asset["blend"] = blend
        if old == "kat-brazier-green":
            off = folder/(new+"-vyp.webp")
            treat(asset["srcVyp"]).save(off,"WEBP",lossless=True,exact=True,method=6)
            asset.update(srcVyp=str(off.relative_to(MAPS)), light=dict(bright=7,dim=12,color="#b9c4a0",intenzita=.5,efekt="zadny",stiny=True))
        save(asset, images)
    manifest["assety"] = list(assets.values())
    write_json(manifest_path, manifest)
    profiles_path.write_text("{\n"+",\n".join(json.dumps(k)+":"+json.dumps(v,separators=(",", ":")) for k,v in profiles.items())+"\n}\n")
    write_json(ROOT/"tools/gen13_asset_qc.json", qc)
    print("IMPORTED 8 top-down assets × 3 variants, 1 off state, 8 local material/effect copies")


if __name__ == "__main__":
    main()
