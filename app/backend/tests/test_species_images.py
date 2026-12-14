import asyncio
import os
import sys
from io import BytesIO

import pytest
from fastapi import HTTPException, UploadFile
from fastapi.testclient import TestClient

from app import catalog_images, db, species_images
from app.api import catalogs, media, pages
from app.ingest import importer
from app.main import app


@pytest.fixture
def species(tmp_path, monkeypatch):
    for mod in (species_images, catalogs, pages, importer):
        monkeypatch.setattr(mod, "ROOT", tmp_path)
    path = "13_Druhy/Druh_Test.md"
    file = tmp_path / path
    file.parent.mkdir()
    file.write_text("---\ndruh:\n  nazev: Testovací druh\n  velikost: Small\n---\n# Testovací druh\nTělo.\n", encoding="utf-8")
    indexer = importer.Importer()
    indexer.upsert_entity(path, indexer.ingest_file(path))
    db.connect().commit()
    base = tmp_path / "13_Druhy/obrazky"
    (base / "sada").mkdir(parents=True)
    yield path, base, TestClient(app)
    importer.delete_page(path)


def test_handbook_species_matches_art_with_punctuation(tmp_path, monkeypatch):
    monkeypatch.setattr(species_images, "ROOT", tmp_path)
    base = tmp_path / "13_Druhy" / "obrazky"
    base.mkdir(parents=True)
    (base / "Druh_Dhakaani_Ghaal_dar.webp").touch()
    (base / "Druh_Dhakaani_Ghaal_dar.thumb.webp").touch()
    assert catalog_images.rule_images("species", "Dhakaani Ghaal’dar", {}) == [
        "/repo/13_Druhy/obrazky/Druh_Dhakaani_Ghaal_dar.thumb.webp",
    ]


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
def test_thumbnail_preference_is_independent_of_checkout_mtimes(species, name, thumb_offset):
    path, base, _ = species
    image = base / name
    thumb = image.with_suffix(".thumb.webp")
    image.write_bytes(b"original")
    thumb.write_bytes(b"preview")
    timestamp = 1_700_000_000_000_000_000
    os.utime(image, ns=(timestamp, timestamp))
    os.utime(thumb, ns=(timestamp + thumb_offset, timestamp + thumb_offset))
    urls = species_images.species_images(path)
    assert urls["obrazky"] == ["/repo/13_Druhy/obrazky/" + name]
    assert urls["nahledy"] == ["/repo/13_Druhy/obrazky/" + thumb.relative_to(base).as_posix()]


@pytest.mark.parametrize("with_thumbnail", [False, True])
def test_upload_invalidates_species_thumbnail(species, monkeypatch, with_thumbnail):
    path, base, _ = species
    monkeypatch.setattr(media, "ROOT", base.parents[1])
    image = base / "Druh_Test.webp"
    thumb = image.with_suffix(".thumb.webp")
    image.write_bytes(b"old original")
    if with_thumbnail:
        thumb.write_bytes(b"old preview")
    result = asyncio.run(media.upload(
        UploadFile(filename=image.name, file=BytesIO(b"new original")),
        dir="13_Druhy/obrazky", u={"login": "test"}))
    assert result["ok"]
    assert image.read_bytes() == b"new original"
    assert not thumb.exists()
    urls = species_images.species_images(path)
    assert urls["nahledy"] == urls["obrazky"]


def test_thumbnail_upload_does_not_delete_itself(species, monkeypatch):
    path, base, _ = species
    monkeypatch.setattr(media, "ROOT", base.parents[1])
    (base / "Druh_Test.webp").write_bytes(b"original")
    asyncio.run(media.upload(
        UploadFile(filename="Druh_Test.thumb.webp", file=BytesIO(b"new preview")),
        dir="13_Druhy/obrazky", u={"login": "test"}))
    assert (base / "Druh_Test.thumb.webp").read_bytes() == b"new preview"
    assert species_images.species_images(path)["nahledy"][0].endswith(".thumb.webp")


def test_rejected_upload_preserves_species_thumbnail(species, monkeypatch):
    _, base, _ = species
    monkeypatch.setattr(media, "ROOT", base.parents[1])
    thumb = base / "Druh_Test.thumb.webp"
    thumb.write_bytes(b"preview")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(media.upload(
            UploadFile(filename="Druh_Test.txt", file=BytesIO(b"invalid")),
            dir="13_Druhy/obrazky", u={"login": "test"}))
    assert exc.value.status_code == 400
    assert thumb.read_bytes() == b"preview"


@pytest.mark.parametrize("extension", [
    ".png", ".jpg", ".jpeg",
    pytest.param(".WEBP", marks=pytest.mark.skipif(
        sys.platform == "win32",
        reason="case-insensitive filesystem merges .WEBP into .webp")),
])
def test_upload_of_different_file_preserves_webp_thumbnail(species, monkeypatch, extension):
    path, base, _ = species
    monkeypatch.setattr(media, "ROOT", base.parents[1])
    image = base / "Druh_Test.webp"
    thumb = image.with_suffix(".thumb.webp")
    image.write_bytes(b"unchanged webp")
    thumb.write_bytes(b"valid preview")
    asyncio.run(media.upload(
        UploadFile(filename="Druh_Test" + extension, file=BytesIO(b"different image")),
        dir="13_Druhy/obrazky", u={"login": "test"}))
    assert image.read_bytes() == b"unchanged webp"
    assert thumb.read_bytes() == b"valid preview"
    assert species_images.species_images(path)["nahledy"][0].endswith(".thumb.webp")
