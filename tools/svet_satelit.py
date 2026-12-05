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


def draw_water(sea, lakes, coast_slope, coarse, middle, fine):
    shelf_width = 9 + 20 * (1 - coast_slope) + middle * 14
    shelf = np.exp(-sea / shelf_width)
    basin = np.exp(-sea / (90 + coarse * 32))
    ocean = blend(np.full((*sea.shape, 3), [12, 31, 51], dtype="float32"),
                  [32, 67, 85], basin)
    ocean = blend(ocean, [85, 131, 126], shelf ** 2 * (.76 - coast_slope * .44))
    ripples = np.sin(sea * .71 + middle * 7 + fine) * np.exp(-sea / 9)
    ocean += (coarse * 9 + middle * 5 + fine * 3 + ripples * 3)[:, :, None]
    lake = blend(np.full((*sea.shape, 3), [42, 73, 74], dtype="float32"),
                 [99, 126, 109], np.exp(-sea / 11) * .61)
    lake += (middle * 7 + fine * 4)[:, :, None]
    return np.where(lakes[:, :, None], lake, ocean)


def relief_light(elevation):
    dy, dx = np.gradient(gaussian_filter(elevation, 1.3))
    normal = np.sqrt(1 + dx * dx + dy * dy)
    light = (.67 + .52 * dx + .54 * dy) / normal
    pocket = np.clip((gaussian_filter(elevation, 8) - elevation) / 38, 0, .55)
    return np.clip((light - .67) * 108 - pocket * 26, -67, 46)


def draw_terrain():
    land = np.zeros((H, W), dtype=bool)
    lakes = np.zeros_like(land)
    for feature in WORLD["pevnina"]:
        mask = polygon(feature["body"])
        fresh = feature["typ"] == "jezero"
        land[mask] = not fresh
        lakes[mask] = fresh
    inland = distance_transform_edt(land)
    sea, nearest = distance_transform_edt(~land, return_indices=True)
    coarse, middle, fine, grain = [noise(n) for n in (230, 41, 8, 2)]
    biomes = {}
    for area in WORLD["oblasti"]:
        biomes.setdefault(area["typ"], np.zeros_like(land))
        biomes[area["typ"]] |= polygon(area["body"])
    blur = lambda types, sigma: gaussian_filter(
        np.logical_or.reduce([biomes.get(t, np.zeros_like(land)) for t in types]).astype("float32"), sigma)
    forests = blur(["les", "haj", "dzungle"], 5)
    forests = np.clip(forests + forests * (1 - forests) * (middle * 2.1 + fine * 1.8), 0, 1)
    mountains = blur(["hory", "velehory"], 15)
    hills = blur(["kopce"], 12)
    desert = blur(["poust"], 13)
    ice = blur(["ledovec"], 8)
    ash = blur(["mrtva_zeme", "mrtvy"], 8)
    rocky = np.clip(mountains + .6 * hills, 0, 1)
    cliffs = Image.new("L", SIZE)
    for feature in WORLD.get("utesy", []):
        if feature["typ"] == "utes" and len(feature["body"]) > 1:
            ImageDraw.Draw(cliffs).line([tuple(p) for p in feature["body"]], fill=255, width=12)
    rocky = np.maximum(rocky, gaussian_filter(np.asarray(cliffs, dtype=np.float32) / 255, 4))
    slope = np.clip(rocky[tuple(nearest)] + .18 * middle, 0, 1)
    water = draw_water(sea, lakes, slope, coarse, middle, fine)
    snowline = np.clip((440 - Y + coarse * 100 + mountains * 100) / 315, 0, 1)
    spine = 1 - np.abs(np.clip(noise(84) * 1.9 + coarse * .75, -1, 1))
    peaks = np.clip(spine + middle * .48 + fine * .13, 0, 1) ** 3
    drainage = np.exp(-np.abs(middle + fine * .2) * 19)
    foothills = np.maximum(hills, gaussian_filter(mountains, 22) * .65)
    elevation = (mountains * (peaks * 93 + 18 - drainage * 12)
                 + foothills * (17 + middle * 20)
                 + np.minimum(inland, 80) * .19
                 + coarse * 19 + fine * (1 + mountains * 5 + forests * 1.2))
    shade = relief_light(elevation) + fine * (4 + forests * 12) + grain * (2 + forests * 10)
    rock = np.clip(mountains * (.27 + peaks * .76), 0, 1)
    rgb = blend(np.full((H, W, 3), [112, 119, 78], dtype="float32"),
                [47, 72, 47], forests * (.90 + .14 * fine))
    rgb = blend(rgb, [167, 125, 81], desert * (.86 + coarse * .27 + middle * .13))
    field = biomes["pole"]
    blocks = ((X + (Y * .25)) // 9 + (Y - X * .12) // 8) % 3
    rgb = blend(rgb, [155, 137, 79], field * (.31 + blocks * .20))
    rgb = blend(rgb, [147, 133, 111], rock)
    rgb = blend(rgb, [223, 235, 232], np.maximum(ice * .90,
                np.clip(snowline + rock * (peaks - .62) * 2, 0, .92)))
    rgb = blend(rgb, [53, 48, 53], ash * .91)
    for s in WORLD["symboly"]:
        if s["typ"] == "sopka":
            d = np.hypot((X - s["x"]) * .94, Y - s["y"])
            throat = np.exp(-((d - 5) / 2.8) ** 2) * np.clip((fine + .30) * 1.5, 0, .9)
            rgb = blend(rgb, [218, 94, 45], throat * ash)
    rgb = blend(rgb, [181, 171, 124], np.exp(-inland/3.3) * .42 * (1 - snowline) * (1 - rocky))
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
