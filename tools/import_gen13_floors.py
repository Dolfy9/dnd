"""Dlažba a podlahové obtisky katakomb z autorských předloh gen13."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

from import_gen10 import MAPS, sprite_profile, write_json

TEXTURES = {
    "tex_flagstone_worn": ("kat-flagstone-worn", "Ošlapané kryptové desky"),
    "tex_flagstone_grimy": ("kat-flagstone-grimy", "Zanesené kryptové desky"),
}
DECALS = {
    "ritual_circle_floor": ("kat-ritual-circle-floor", "Vyrytý nekromantův kruh", 7.6),
    "floor_mosaic_skull": ("kat-floor-mosaic-skull", "Popraskaná kostnicová mozaika", 5),
}


def seamless(image):
    rgb = np.asarray(image.convert("RGB"), dtype=float)
    height, width = rgb.shape[:2]
    boundary = np.zeros_like(rgb)
    boundary[0] = rgb[-1]-rgb[0]
    boundary[-1] = -boundary[0]
    boundary[:, 0] += rgb[:, -1]-rgb[:, 0]
    boundary[:, -1] -= rgb[:, -1]-rgb[:, 0]
    denominator = 2*np.cos(2*np.pi*np.arange(height)/height)[:, None]+2*np.cos(2*np.pi*np.arange(width)/width)[None, :]-4
    denominator[0, 0] = 1
    spectrum = np.fft.fft2(boundary, axes=(0, 1))/denominator[:, :, None]
    spectrum[0, 0] = 0
    smooth = np.fft.ifft2(spectrum, axes=(0, 1)).real
    return Image.fromarray(np.clip(rgb-smooth, 0, 255).astype("uint8"))


def feather(image, inner=.76):
    image = image.convert("RGBA")
    yy, xx = np.mgrid[-1:1:complex(image.height), -1:1:complex(image.width)]
    fade = np.clip((1-np.hypot(xx, yy))/(1-inner), 0, 1)
    fade = fade*fade*(3-2*fade)
    image.putalpha(Image.fromarray((np.asarray(image.getchannel("A"))*fade).astype("uint8")))
    return image


def import_floors(source):
    missing = [name for name in [*TEXTURES, *DECALS] if not (source/(name+".png")).is_file()]
    if missing:
        raise ValueError("Chybí zdroje: "+", ".join(missing))
    originals = {name: Image.open(source/(name+".png")).convert("RGB") for name in [*TEXTURES, *DECALS]}
    textures_path = MAPS/"bojove/textury/textury.json"
    assets_path = MAPS/"bojove/assets/assety.json"
    profiles_path = MAPS/"bojove/assets/stiny.json"
    textures, assets = json.loads(textures_path.read_text()), json.loads(assets_path.read_text())
    profiles = json.loads(profiles_path.read_text())
    for name, (key, title) in TEXTURES.items():
        path = MAPS/"bojove/textury"/(key+".webp")
        seamless(originals[name]).save(path, "WEBP", lossless=True, method=6)
        entry = dict(id=key, nazev=title, src=str(path.relative_to(MAPS)), cells=6)
        textures["textury"] = [t for t in textures["textury"] if t["id"]!=key]+[entry]
    for name, (key, title, size) in DECALS.items():
        path = MAPS/"bojove/assets/Katakomby"/(key+".webp")
        image = feather(originals[name], .84 if name=="ritual_circle_floor" else .76)
        image.save(path, "WEBP", lossless=True, exact=True, method=6)
        hull, ratio = sprite_profile(image)
        profiles[key] = dict(hulls=[hull], ratios=[ratio])
        entry = dict(id=key, nazev=title, src=str(path.relative_to(MAPS)), kategorie="Katakomby", w=size, h=size,
                     vyska=0, z=-12, stin=False, anim=False, custom=False, varianty=[], tags=["Katakomby", "gen13", "podlaha"])
        assets["assety"] = [a for a in assets["assety"] if a["id"]!=key]+[entry]
    image = originals["tex_flagstone_grimy"].resize((512, 128)).convert("RGBA")
    image = ImageEnhance.Brightness(image).enhance(.28)
    yy, xx = np.mgrid[-1:1:complex(image.height), -1:1:complex(image.width)]
    alpha = np.maximum(0, 1-xx**6)*np.maximum(0, 1-yy**2)**2
    image.putalpha(Image.fromarray((alpha*210).astype("uint8")))
    path = MAPS/"bojove/assets/Katakomby/kat-wall-base-grime.webp"
    image.save(path, "WEBP", lossless=True, exact=True, method=6)
    key = "kat-wall-base-grime"
    hull, ratio = sprite_profile(image)
    profiles[key] = dict(hulls=[hull], ratios=[ratio])
    entry = dict(id=key, nazev="Usazená špína u paty zdi", src=str(path.relative_to(MAPS)), kategorie="Katakomby",
                 w=4, h=1, vyska=0, z=-13, stin=False, anim=False, blend="multiply", custom=False, varianty=[], tags=["Katakomby", "gen13", "podlaha"])
    assets["assety"] = [a for a in assets["assety"] if a["id"]!=key]+[entry]
    write_json(textures_path, textures)
    write_json(assets_path, assets)
    profiles_path.write_text("{\n"+",\n".join(json.dumps(k)+":"+json.dumps(v,separators=(",", ":")) for k,v in profiles.items())+"\n}\n")


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    import_floors(parser.parse_args().source)
