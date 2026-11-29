import os

import pytest
from fastapi.testclient import TestClient

from app import db, species_images
from app.api import catalogs, pages
from app.ingest import importer
from app.main import app


@pytest.fixture
def species(tmp_path, monkeypatch):
    for mod in (species_images, catalogs, pages, importer):
        monkeypatch.setattr(mod, "ROOT", tmp_path)
    path = "13_Druhy/Druh_Test.md"
    file = tmp_path / path
    file.parent.mkdir()
    file.write_text("---\ndruh:\n  nazev: Testovací druh\n  velikost: Small\n---\n# Testovací druh\nTělo.\n")
    indexer = importer.Importer()
    indexer.upsert_entity(path, indexer.ingest_file(path))
    db.connect().commit()
    base = tmp_path / "13_Druhy/obrazky"
    (base / "sada").mkdir(parents=True)
    yield path, base, TestClient(app)
    importer.delete_page(path)


def test_images_order_sparse_slots_and_optional_thumbnails(species):
    path, base, client = species
    for name in ("Druh_Test.webp", "sada/Druh_Test_1.webp", "sada/Druh_Test_3.webp", "sada/Druh_Test_3.thumb.webp", "sada/Druh_Test_2.thumb.webp"):
        (base / name).write_bytes(b"webp")
    expected = ["/repo/13_Druhy/obrazky/" + n for n in ("Druh_Test.webp", "sada/Druh_Test_1.webp", "sada/Druh_Test_3.webp")]
    listing = client.get("/api/catalog/druhy?q=Testovací&sort=name&order=desc&page=1&size=1").json()
    row = listing["items"][0]
    assert row["obrazky"] == expected
    assert row["nahledy"] == expected[:2] + [expected[2].replace(".webp", ".thumb.webp")]
    for response in (client.get(f"/api/entities/{row['id']}"), client.get("/api/entities/by-path", params={"path": path}), client.get("/api/page", params={"path": path})):
        assert response.status_code == 200
        detail = response.json()
        entity = detail.get("entity", detail)
        assert entity["obrazky"] == row["obrazky"]
        assert entity["nahledy"] == row["nahledy"]


def test_missing_images_and_secret_detail(species):
    path, _, client = species
    assert species_images.species_images(path) == {"obrazky": [], "nahledy": []}
    row = client.get("/api/catalog/druhy?q=Testovací").json()["items"][0]
    assert not row["obrazek"] and row["obrazky"] == []
    con = db.connect()
    con.execute("UPDATE pages SET secret=1 WHERE path=?", (path,))
    con.commit()
    assert client.get("/api/catalog/druhy?q=Testovací").json()["items"] == []
    assert client.get(f"/api/entities/{row['id']}").status_code == 404
    assert client.get("/api/page", params={"path": path}).status_code == 404


def test_original_image_is_not_required(species):
    path, base, _ = species
    (base / "sada/Druh_Test_2.webp").write_bytes(b"webp")
    assert species_images.species_images(path)["obrazky"] == ["/repo/13_Druhy/obrazky/sada/Druh_Test_2.webp"]


def test_catalog_search_excludes_image_urls(species):
    _, base, client = species
    (base / "sada/Druh_Test_1.webp").write_bytes(b"webp")
    for query in ("sa", "sada", "webp"):
        result = client.get("/api/catalog/druhy", params={"q": query, "size": 1}).json()
        assert result["items"] == []
        assert result["total"] == 0
    result = client.get("/api/catalog/druhy", params={"q": "Testovací", "size": 1}).json()
    assert result["total"] == 1
    assert result["items"][0]["obrazky"] == ["/repo/13_Druhy/obrazky/sada/Druh_Test_1.webp"]


@pytest.mark.parametrize("name", ["Druh_Test.webp", "sada/Druh_Test_1.webp"])
@pytest.mark.parametrize("thumb_offset", [-1, 0, 1])
def test_thumbnail_must_be_at_least_as_new_as_original(species, name, thumb_offset):
    path, base, _ = species
    image = base / name
    thumb = image.with_suffix(".thumb.webp")
    image.write_bytes(b"original")
    thumb.write_bytes(b"preview")
    timestamp = 1_700_000_000_000_000_000
    os.utime(image, ns=(timestamp, timestamp))
    os.utime(thumb, ns=(timestamp + thumb_offset, timestamp + thumb_offset))
    expected = thumb if thumb_offset >= 0 else image
    urls = species_images.species_images(path)
    assert urls["obrazky"] == ["/repo/13_Druhy/obrazky/" + name]
    assert urls["nahledy"] == ["/repo/13_Druhy/obrazky/" + expected.relative_to(base).as_posix()]
