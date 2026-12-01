#!/usr/bin/env python3
"""Náhled a bezpečný export obrysů území z vektorových hranic atlasu."""

import argparse
import json
from math import ceil
from pathlib import Path

from shapely import LineString, Point, Polygon, make_valid, snap, union_all
from shapely.ops import nearest_points, polygonize


def polygons(geometry):
    if geometry.geom_type == "Polygon":
        if not geometry.is_empty:
            yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygons(part)


def polygon(body):
    return union_all(list(polygons(make_valid(Polygon(body)))))


def region(zone):
    area = Polygon()
    rings = zone.get("body") or [
        group if isinstance(group[0][0], (float, int)) else group[0]
        for group in zone.get("pas", []) if group and group[0]
    ]
    for ring in rings:
        if len(ring) >= 3:
            area = area.symmetric_difference(polygon(ring))
    return area


def land_area(coasts):
    land = Polygon()
    for record in coasts:
        if record.get("typ") in {"pevnina", "ostrov", "jezero"} and len(record.get("body", [])) >= 3:
            patch = polygon(record["body"])
            land = land.difference(patch) if record.get("typ") == "jezero" else land.union(patch)
    return land


def network(coast, lines):
    paths = [coast, *lines.values()]
    joins = []
    for i, line in enumerate(paths[1:], 1):
        if line.is_closed:
            continue
        for vertex in (line.coords[0], line.coords[-1]):
            end = Point(vertex)
            gap, target = min((end.distance(path), j) for j, path in enumerate(paths) if j != i)
            if 1e-8 < gap <= 2:
                pt = nearest_points(end, paths[target])[1]
                paths[target] = snap(paths[target], pt, 1e-8)
                joins.append(LineString([end, pt]))
    return union_all([*paths, *joins])


def named_lines(records):
    for i, record in enumerate(records):
        text = record.get("pozn") or ""
        if text.startswith("hranice ") and " / " in text:
            yield i, text.removeprefix("hranice ").split(" (", 1)[0].split(" / ", 1)


def distances(boundary, lines):
    if not lines or boundary.is_empty:
        return None
    weighted = length = largest = 0
    for line in lines:
        count = ceil(line.length)
        step = line.length / count
        values = [boundary.distance(line.interpolate((i + .5) * step)) for i in range(count)]
        weighted += sum(values) * step
        largest = max(largest, *values, boundary.distance(Point(line.coords[0])),
                      boundary.distance(Point(line.coords[-1])))
        length += line.length
    return weighted / length, largest


def follows_named_borders(area, original, lines):
    before = distances(original.boundary, lines)
    if before is None:
        return True
    after = distances(area.boundary, lines)
    return after[0] <= before[0] + .25 and after[1] <= before[1] + 1


def rebuild(data, places):
    zones = data["zeme"]
    if not zones:
        raise ValueError("Mapa nemá žádná území.")
    old = [region(zone) for zone in zones]
    seeds = {p["nazev"]: Point(p["x"], p["y"]) for p in places if p.get("typ") == "zeme"}
    land = land_area(data.get("pevnina", []))
    if land.is_empty:
        raise ValueError("Mapa nemá žádnou pevninu.")
    lines = {
        i: LineString(record["body"])
        for i, record in enumerate(data.get("hranice", []))
        if len(set(map(tuple, record.get("body", [])))) >= 2
    }
    declared = list(named_lines(data.get("hranice", [])))
    coverage = [0.0 for _ in zones]
    assigned = [[] for _ in zones]
    contested = []
    for face in polygonize(network(land.boundary, lines)):
        if not land.covers(face.representative_point()):
            continue
        claims = [i for i, z in enumerate(zones) if z["nazev"] in seeds and face.covers(seeds[z["nazev"]])]
        overlaps = [face.intersection(area).area for area in old]
        if len(claims) > 1:
            contested.append([zones[i]["nazev"] for i in claims])
            continue
        owner = claims[0] if claims else max(range(len(zones)), key=overlaps.__getitem__)
        if claims or overlaps[owner] > face.area / 2:
            assigned[owner].append(face)
            coverage[owner] += overlaps[owner]

    candidates = {i: union_all(faces) for i, faces in enumerate(assigned)
                  if faces and coverage[i] >= old[i].area * .95}
    candidates = {
        i: area for i, area in candidates.items()
        if all(area.intersection(part).area > part.area / 2 for part in polygons(old[i]))
    }
    candidates = {
        i: area for i, area in candidates.items()
        if follows_named_borders(area, old[i], [lines[j] for j, pair in declared if zones[i]["nazev"] in pair and j in lines])
    }
    # Neměň plochy přes hranice států, které zůstávají na původním obrysu.
    while True:
        reject = {
            i for i, area in candidates.items()
            if any(area.intersection(previous).area > min(area.area, previous.area) * .02
                   for j, previous in enumerate(old) if j != i and j not in candidates and previous.area)
        }
        if not reject:
            break
        for i in reject:
            del candidates[i]

    out = []
    for i, zone in enumerate(zones):
        if i not in candidates:
            out.append(zone)
            continue
        parts = sorted(polygons(candidates[i]), key=lambda p: (-p.area, p.bounds))
        rings = [[list(p) for p in ring.coords[:-1]] for part in parts for ring in (part.exterior, *part.interiors)]
        out.append({**zone, "body": rings})
    return out, old, candidates, contested, lines, declared


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("svet", type=Path)
    parser.add_argument("mista", type=Path)
    parser.add_argument("--vystup", type=Path, help="nová kopie světové mapy (bez přepsání existujících souborů)")
    args = parser.parse_args()
    data = json.loads(args.svet.read_text(encoding="utf-8-sig"))
    places = json.loads(args.mista.read_text(encoding="utf-8-sig"))["mista"]
    zones, old, candidates, contested, lines, declared = rebuild(data, places)
    print("Území | Stav | Odchylka hranic před (průměr / max px) | Po")
    for i, zone in enumerate(zones):
        name = zone["nazev"]
        relevant = [lines[j] for j, pair in declared if name in pair and j in lines]
        before = distances(old[i].boundary, relevant)
        after = distances(candidates.get(i, old[i]).boundary, relevant)
        before_text = "—" if before is None else f"{before[0]:.2f} / {before[1]:.2f}"
        after_text = "—" if after is None else f"{after[0]:.2f} / {after[1]:.2f}"
        print(f"{name} | {'obnoveno' if i in candidates else 'ponecháno'} | {before_text} | {after_text}")
    for names in contested:
        print(f"Nejednoznačná plocha (více popisků): {', '.join(names)}.")
    if args.vystup:
        with args.vystup.open("x", encoding="utf-8") as output:
            json.dump({**data, "zeme": zones}, output, ensure_ascii=False, indent=1)
            output.write("\n")
        print(f"Náhled zapsán do nové kopie: {args.vystup}")
    else:
        print("Pouze náhled; žádný soubor nebyl změněn.")


if __name__ == "__main__":
    main()
