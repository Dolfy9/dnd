#!/usr/bin/env python3
"""Satelitní podklad a průhledná vrstva oblaků z 11_Mapy/svet.json."""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter

MAPS = Path(__file__).resolve().parents[1] / "11_Mapy"
WORLD = json.loads((MAPS / "svet.json").read_text(encoding="utf-8"))
SIZE = W, H = WORLD["sirka"], WORLD["vyska"]
Y, X = np.mgrid[:H, :W].astype("float32")
rng = np.random.default_rng(98138)


def polygon(points):
    image = Image.new("1", SIZE)
    ImageDraw.Draw(image).polygon([tuple(p) for p in points], fill=1)
    return np.array(image)


def noise(step):
    raw = rng.random((H // step + 2, W // step + 2), dtype=np.float32)
    return np.array(Image.fromarray(raw).resize(SIZE, Image.Resampling.BICUBIC)) - .5


def blend(base, color, strength):
    a = np.clip(strength, 0, 1)[:, :, None]
    return base * (1 - a) + np.asarray(color, dtype=np.float32) * a


def draw_terrain():
    land = np.zeros((H, W), dtype=bool)
    for feature in WORLD["pevnina"]:
        land[polygon(feature["body"])] = feature["typ"] != "jezero"
    inland = distance_transform_edt(land)
    sea = distance_transform_edt(~land)
    coarse, middle, fine, grain = [noise(n) for n in (230, 41, 8, 2)]
    biomes = {}
    for area in WORLD["oblasti"]:
        biomes.setdefault(area["typ"], np.zeros_like(land))
        biomes[area["typ"]] |= polygon(area["body"])
    blur = lambda types, sigma: gaussian_filter(
        np.logical_or.reduce([biomes.get(t, np.zeros_like(land)) for t in types]).astype("float32"), sigma)
    forests = blur(["les", "haj", "dzungle"], 5)
    mountains = blur(["hory", "velehory"], 12)
    hills = blur(["kopce"], 9)
    desert = blur(["poust"], 10)
    ice = blur(["ledovec"], 8)
    ash = blur(["mrtva_zeme", "mrtvy"], 8)
    waves = np.sin(sea * .65 + coarse * 3 + fine) * np.exp(-sea/18)
    shelf = np.exp(-sea / (15 + middle * 11))
    water = blend(np.full((H, W, 3), [9, 32, 54], dtype="float32"),
                  [35, 132, 143], shelf * .83) + (coarse * 15 + middle * 8 + fine * 4 + waves * 7)[:, :, None]
    water = blend(water, [130, 195, 167], np.exp(-sea/2.2) * .40)
    snowline = np.clip((440 - Y + coarse * 100 + mountains * 100) / 315, 0, 1)
    peaks = np.power(np.clip(1 - np.abs(middle * 2.8 + fine * .50), 0, 1), 2.4)
    elev = (mountains * (peaks * 71 + 14) + hills * (14 + middle * 16)
            + coarse * 10 + fine * (0.9 + mountains * 4 + forests * 1.6)
            + grain * (.26 + .9 * forests))
    dy, dx = np.gradient(gaussian_filter(elev, 1.2))
    shade = np.clip((dx + dy) * 12, -59, 55) + fine * 12 + grain * 10
    rock = np.clip(mountains * (.48 + peaks * .68), 0, 1)
    rgb = blend(np.full((H, W, 3), [104, 115, 72], dtype="float32"),
                [34, 68, 52], forests * (.82 + .18 * fine))
    rgb = blend(rgb, [171, 122, 77], desert * (.88 + coarse * .21))
    field = biomes["pole"]
    blocks = ((X + (Y * .25)) // 9 + (Y - X * .12) // 8) % 3
    rgb = blend(rgb, [155, 137, 79], field * (.31 + blocks * .20))
    rgb = blend(rgb, [115, 109, 97], rock)
    rgb = blend(rgb, [223, 235, 232], np.maximum(ice * .90,
                np.clip(snowline + rock * (peaks - .62) * 2, 0, .92)))
    rgb = blend(rgb, [53, 48, 53], ash * .91)
    for s in WORLD["symboly"]:
        if s["typ"] == "sopka":
            d = np.hypot((X - s["x"]) * .94, Y - s["y"])
            throat = np.exp(-((d - 5) / 2.8) ** 2) * np.clip((fine + .30) * 1.5, 0, .9)
            rgb = blend(rgb, [218, 94, 45], throat * ash)
    rgb = blend(rgb, [188, 181, 135], np.exp(-inland/3.3) * .53 * (1 - snowline))
    rgb += shade[:, :, None]
    merged = np.where(land[:, :, None], rgb, water)
    vignette = np.clip(((X-W*.52)/(W*.67))**2+((Y-H*.49)/(H*.68))**2-.54, 0, .22)
    merged = blend(merged, [8, 20, 36], vignette * .64)
    return Image.fromarray(np.clip(merged, 0, 255).astype("uint8"))


def draw_clouds():
    bands = noise(116) * .75 + noise(42) * .29 + noise(14) * .15
    a = np.clip((bands - .24) * 1.45, 0, .36)
    a *= .43 + .57 * np.clip((700 - Y) / 660, 0, 1)
    rgba = np.full((H, W, 4), [208, 227, 230, 0], dtype="uint8")
    rgba[:, :, 3] = (a * 255).astype("uint8")
    return Image.fromarray(rgba)


if __name__ == "__main__":
    draw_terrain().save(MAPS / "Montelien_satelit.webp", quality=85, method=6)
    draw_clouds().save(MAPS / "Montelien_oblaka.webp", quality=72, method=6)
