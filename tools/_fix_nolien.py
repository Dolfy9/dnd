"""Jednorázová oprava: Nölien v 11_Mapy/svet.json dostane území podle
nakreslených hranic DM z tools/svet_kresba.json (uzemi nazev=Nölien),
ořezané o pevninu a o území ostatních států. Přepočítá 'pas' a doplní
sdílené 'hranice' jako svet_lore.py."""
import json
from pathlib import Path

from shapely.geometry import LineString, Polygon
from shapely.ops import linemerge, polygonize, unary_union

R = Path(__file__).resolve().parent.parent
SVET = R / "11_Mapy" / "svet.json"
KRESBA = Path(__file__).resolve().parent / "svet_kresba.json"


def geoms(g):
    return list(g.geoms) if hasattr(g, "geoms") else [g]


def body(p):
    return [[round(x), round(y)] for x, y in list(p.exterior.coords)[:-1]]


def body_presne(p):
    return [[round(float(x), 3), round(float(y), 3)] for x, y in list(p.exterior.coords)[:-1]]


def main():
    svet = json.loads(SVET.read_text(encoding="utf-8"))
    kresba = json.loads(KRESBA.read_text(encoding="utf-8"))

    pev = [Polygon(p["body"]).buffer(0) for p in svet["pevnina"] if p["typ"] == "pevnina" and len(p["body"]) > 2]
    jez = [Polygon(p["body"]).buffer(0) for p in svet["pevnina"] if p["typ"] != "pevnina" and len(p["body"]) > 2]
    land = unary_union(pev).difference(unary_union(jez)) if jez else unary_union(pev)

    nolien_dm = unary_union([
        Polygon(u["body"]).buffer(0)
        for u in kresba.get("uzemi", [])
        if u.get("nazev") == "Nölien" and len(u.get("body", [])) >= 3
    ])
    print("DM uzemi Nölien:", round(nolien_dm.area), "px2")

    cizi = {}
    for z in svet["zeme"]:
        if z["nazev"] == "Nölien":
            continue
        cizi[z["nazev"]] = unary_union([
            Polygon(r).buffer(0) for r in z.get("body", []) if len(r) >= 3
        ])
    nove = nolien_dm.intersection(land).difference(unary_union(list(cizi.values())))
    polys = [p for p in geoms(nove) if p.geom_type == "Polygon" and p.area > 1]
    polys.sort(key=lambda p: -p.area)
    print("Nový Nölien:", round(nove.area), "px2,", len(polys), "polygonů")
    for p in polys:
        print("   ", round(p.area), tuple(round(v) for v in p.bounds))

    U = unary_union(polys)
    cb = land.boundary.buffer(7)
    pas = [[body(p.simplify(1.2))] + [[[round(x), round(y)] for x, y in r.coords[:-1]] for r in p.interiors]
           for p in geoms(U.difference(U.buffer(-7)).difference(land.boundary.buffer(3)))
           if p.geom_type == "Polygon" and p.area >= 40]

    nove_hranice = []
    for nazev, B in cizi.items():
        if not U.buffer(6).intersects(B):
            continue
        seg = U.boundary.intersection(B.buffer(6)).difference(cb)
        seg = linemerge([g for g in geoms(seg) if g.geom_type == "LineString"]) if seg.geom_type != "LineString" else seg
        for g in geoms(seg):
            if g.geom_type == "LineString" and g.length > 25:
                g = g.simplify(1.5)
                nove_hranice.append({
                    "typ": "hranice",
                    "pozn": f"hranice Nölien / {nazev} (vypočtená, návrh)",
                    "body": [[round(x), round(y)] for x, y in g.coords],
                })
                print(f"   hranice Nölien/{nazev}: {round(g.length)} px")

    for z in svet["zeme"]:
        if z["nazev"] == "Nölien":
            z["body"] = [body_presne(p) for p in polys]
            z["pas"] = pas
            z["pozn"] = "území Nölienu podle hranic nakreslených DM (doplněno)"
            break

    svet["hranice"] = svet.get("hranice", []) + nove_hranice
    SVET.write_text(
        json.dumps(svet, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{"),
        encoding="utf-8",
    )
    print("Zapsáno do svet.json, nových hranic:", len(nove_hranice))


if __name__ == "__main__":
    main()
