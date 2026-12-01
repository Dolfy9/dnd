import json
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from app import config, db
from app.engine.compute import compute
from app.ingest import rules, tcoe_pdf
from app.main import app


@pytest.fixture
def legacy_book(tmp_path, monkeypatch):
    monkeypatch.setattr(rules, "DATA_DIR", tmp_path)
    entries = [
        ("subclass", "Peace Domain", "podtridy", {"trida": "Cleric",
            "rysy": {"Emboldening Bond": {"uroven": 1, "text": "A feature"}}}),
        ("spell", "Summon Beast", "kouzla", {"uroven": 2}),
        ("species", "Custom Lineage", "puvod", {}),
    ]
    (tmp_path / "tcoe.json").write_text(json.dumps([
        {"kind": kind, "name": name, "key": "tcoe:" + name,
         "data": {"oddil": group, "legacy": True, "kniha": "tcoe", "zdroj": tcoe_pdf.SOURCE,
                  "strana": 33, "pdf_strany": [34, 34], "text": "Local text.", **more}}
        for kind, name, group, more in entries
    ]), encoding="utf-8")
    rules.load()
    yield TestClient(app)
    (tmp_path / "tcoe.json").unlink()
    rules.load()


def test_legacy_details_are_opt_in_and_replace_the_stub(legacy_book):
    client = legacy_book
    key = quote("tcoe:Peace Domain", safe="")
    base = "/api/rules/list/subclass?katalog=true&q=Peace%20Domain"
    assert client.get(base).json()["items"] == []
    visible, = client.get(base + "&legacy=true").json()["items"]
    assert visible["key"] == "tcoe:Peace Domain"
    for path in (f"/api/rules/subclass/{key}?html=true", f"/api/prirucka/polozka/subclass/{key}?lang=cs"):
        assert client.get(path).status_code == 404
        result = client.get(path + "&legacy=true").json()
        assert "Emboldening Bond" in result["html"]
        assert "tcoe.pdf#page=34" in result["html"]
    assert client.get("/api/prirucka/legacy/tcoe.pdf").status_code == 401


def test_legacy_book_is_searchable_without_changing_default_builder(legacy_book):
    client = legacy_book
    results = lambda path: client.get(path).json()["items"]
    assert not results("/api/postava/obsah?kind=subclass&q=Peace%20Domain")
    assert not results("/api/rules/list/subclass?q=Peace%20Domain&legacy=true")
    assert not results("/api/catalog/druhy?q=Custom%20Lineage")
    assert results("/api/catalog/druhy?q=Custom%20Lineage&legacy=true")[0]["legacy"]
    modern = results("/api/rules/list/spell?katalog=true&q=Summon%20Beast")
    assert modern and not any(row["data"].get("legacy") for row in modern)
    both = results("/api/rules/list/spell?katalog=true&q=Summon%20Beast&legacy=true")
    assert {row["key"] for row in both} == {modern[0]["key"], "tcoe:Summon Beast"}
    base = "/api/prirucka/hledat?q=Peace%20Domain"
    url = "/prirucka/tcoe/podtridy#i-tcoe%3APeace%20Domain"
    assert not any(row["url"] == url for row in results(base))
    assert any(row["url"] == url for row in results(base + "&legacy=true"))
    path = "/api/prirucka/tcoe/podtridy"
    assert client.get(path).status_code == 404
    assert client.get(path + "?legacy=true").json()["polozky"][0]["key"] == "tcoe:Peace Domain"
    assert all(row["key"] != "tcoe:Peace Domain"
               for row in client.get("/api/search?q=Peace%20Domain").json()["groups"].get("Knihovna pravidel", []))


def test_saved_legacy_species_keeps_its_speed(legacy_book):
    assert compute({"druh": "Centaur"})["speed"] == 40
    assert not legacy_book.get("/api/postava/obsah?kind=species&q=Centaur").json()["items"]


def test_species_catalog_lists_centaur_once_with_legacy_enabled(legacy_book):
    path = "13_Druhy/Druh_Centaur.md"
    con = db.connect()
    con.execute("INSERT INTO entities(type,path,slug,name,data,status,tags,created_at,updated_at)"
                " VALUES(?,?,?,?,?,?,?,?,?)",
                ("druh", path, "druh-centaur", "Centaur", db.jdump({"legacy": True}), "", "[]", db.now(), db.now()))
    con.commit()
    try:
        row, = legacy_book.get("/api/catalog/druhy?q=Centaur&legacy=true").json()["items"]
        assert row["path"] == path
    finally:
        con.execute("DELETE FROM entities WHERE path=?", (path,))
        con.commit()


def test_import_artifacts_are_not_public_repo_media(tmp_path, monkeypatch):
    data = tmp_path / "app" / "data"
    data.mkdir(parents=True)
    monkeypatch.setattr(config, "ROOT", tmp_path)
    monkeypatch.setattr(config, "DATA_DIR", data)
    client = TestClient(app)
    for name in ("tcoe.pdf", "tcoe.json", "public.pdf"):
        (data / name).write_text("test")
    for name in ("tcoe.pdf", "tcoe.json"):
        assert client.get(f"/repo/app/data/{name}").status_code == 404
    assert client.get("/repo/app/data/public.pdf").status_code == 200
    assert client.get("/api/prirucka/legacy/tcoe.pdf").status_code == 401


def test_pdf_import_splits_shared_pages_and_verifies_heading_order(tmp_path, monkeypatch):
    index = tmp_path / "tcoe.tsv"
    index.write_text("subclass|Cleric|1|Peace Domain|\nspell|kouzla|2|Example|\n", encoding="utf-8")
    monkeypatch.setattr(tcoe_pdf, "INDEX", index)
    pages = ["PEACE DOMAIN\nEMBOLDENING BOND\n1st-leve Peace Domain fe ature\nA feature.",
             "Feature continued.\nEXAMPLE\nFootnote.\nEXAMPLE\n3rd-level evocation\nA spell.",
             ""]
    subclass, spell = tcoe_pdf.entries(pages)
    assert subclass["data"]["rysy"]["Emboldening Bond"]["text"].startswith("A feature.")
    assert subclass["data"]["pdf_strany"] == [1, 2]
    assert spell["data"]["uroven"] == 3
    assert spell["data"]["text"].endswith("A spell.")
    with pytest.raises(ValueError, match="Example"):
        tcoe_pdf.entries([pages[0], "", ""])
