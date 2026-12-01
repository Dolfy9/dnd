import importlib.util
import json
import sys
from pathlib import Path

import pytest

pytest.importorskip("shapely", minversion="2.0")

ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("obnovit_obrysy", ROOT / "tools" / "obnovit_obrysy.py")
repair = importlib.util.module_from_spec(spec)
spec.loader.exec_module(repair)


@pytest.fixture
def atlas():
    return {
        "pevnina": [
            {"typ": "pevnina", "body": [[0, 0], [100, 0], [100, 100], [0, 100]]},
            {"typ": "jezero", "body": [[10, 10], [15, 10], [15, 15], [10, 15]]},
        ],
        "hranice": [{"pozn": "hranice Levá / Pravá (kresba)", "body": [[50, 1], [51, 50], [50, 100]]}],
        "zeme": [
            {"nazev": "Levá", "body": [[[0, 0], [49, 0], [49, 100], [0, 100]]]},
            {"nazev": "Pravá", "body": [[[49, 0], [100, 0], [100, 100], [49, 100]]]},
        ],
    }, [{"nazev": "Levá", "typ": "zeme", "x": 30, "y": 30},
        {"nazev": "Pravá", "typ": "zeme", "x": 70, "y": 70}]


def test_closed_faces_follow_the_vector_border_and_keep_lake_holes(atlas):
    data, places = atlas
    zones, _, candidates, contested, lines, _ = repair.rebuild(data, places)
    assert not contested
    assert set(candidates) == {0, 1}
    left, right = map(repair.region, zones)
    assert left.boundary.intersection(right.boundary).covers(lines[0])
    assert not left.covers(repair.Point(12, 12))
    assert left.intersection(right).area == 0
    assert data["zeme"][0]["body"][0][1] == [49, 0]


def test_open_boundary_does_not_reassign_either_contour(atlas):
    data, places = atlas
    data["hranice"][0]["body"][0][1] = 20
    zones, _, candidates, contested, _, _ = repair.rebuild(data, places)
    assert not candidates
    assert contested == [["Levá", "Pravá"]]
    assert zones == data["zeme"]


def test_export_is_opt_in_and_cannot_overwrite_the_source(atlas, tmp_path, monkeypatch):
    data, places = atlas
    source, labels, preview = (tmp_path / name for name in ("svet.json", "mista.json", "nahled.json"))
    source.write_text(json.dumps(data))
    labels.write_text(json.dumps({"mista": places}))
    original = source.read_bytes()
    args = ["obnovit_obrysy", str(source), str(labels)]
    monkeypatch.setattr(sys, "argv", args)
    repair.main()
    assert not preview.exists()
    monkeypatch.setattr(sys, "argv", [*args, "--vystup", str(source)])
    with pytest.raises(FileExistsError):
        repair.main()
    monkeypatch.setattr(sys, "argv", [*args, "--vystup", str(preview)])
    repair.main()
    exported = json.loads(preview.read_text(encoding="utf-8"))
    assert exported["hranice"] == data["hranice"]
    assert exported["pevnina"] == data["pevnina"]
    assert exported["zeme"] != data["zeme"]
    assert source.read_bytes() == original


@pytest.fixture(scope="module")
def default_repair():
    data, places = (json.loads((ROOT / "11_Mapy" / f"{name}.json").read_text(encoding="utf-8"))
                    for name in ("svet", "mista"))
    return data, repair.rebuild(data, places["mista"])


def test_default_repair_keeps_each_northern_island(default_repair):
    data, (zones, old, *_) = default_repair
    index = next(i for i, z in enumerate(data["zeme"]) if z["nazev"] == "Divoký Sever")
    result = repair.region(zones[index])
    parts = list(repair.polygons(old[index]))
    assert len(parts) >= 12
    assert all(result.intersection(part).area > part.area / 2 for part in parts)


def test_default_repaired_territories_do_not_overlap_other_territories(default_repair):
    _, (zones, _, candidates, *_) = default_repair
    assert candidates
    result = [repair.region(z) for z in zones]
    for i in candidates:
        for j, other in enumerate(result):
            if i != j:
                assert result[i].intersection(other).area <= 1e-6, (zones[i]["nazev"], zones[j]["nazev"])
    by_name = {z["nazev"]: region for z, region in zip(zones, result)}
    assert by_name["Mönohen"].intersection(by_name["Banerbo"]).area <= 1e-6
