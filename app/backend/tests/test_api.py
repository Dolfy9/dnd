"""API testy: postava endpoints + přílohy (TestClient, dočasné ROOT)."""
import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, security
from app.api import media as media_mod, pages as pages_mod
from app.ingest import importer as importer_mod, mirror as mirror_mod
from app.main import app

from fastapi import Request


def _fake_user(request: Request):
    """Testovací uživatel podle hlavičky X-Test-Role (default editor)."""
    role = request.headers.get("x-test-role", "editor")
    return {"login": "t_" + role, "name": role, "role": role, "csrf": "x"}


@pytest.fixture(autouse=True)
def _auth_override():
    app.dependency_overrides[security.user] = _fake_user
    yield
    app.dependency_overrides.clear()


@pytest.fixture()
def client_editor():
    c = TestClient(app)
    c.headers["x-test-role"] = "editor"
    return c


@pytest.fixture()
def client_player():
    c = TestClient(app)
    c.headers["x-test-role"] = "player"
    return c


@pytest.fixture()
def client_anon():
    # bez override → skutečný security.user → nepřihlášený
    app.dependency_overrides.clear()
    yield TestClient(app)
    app.dependency_overrides[security.user] = _fake_user


# ---------- postava_api ----------

def test_nahled(client_editor):
    r = client_editor.post("/api/postava/nahled", json={
        "data": {"tridy": [{"trida": "Fighter", "uroven": 2}],
                 "druh": "Dragonborn",
                 "atributy": {"STR": 14, "DEX": 10, "CON": 16, "INT": 8,
                              "WIS": 13, "CHA": 12},
                 "zbroj": {"nazev": "Chain Mail", "typ": "heavy",
                           "zakladni_ac": 16, "stit": True}}})
    assert r.status_code == 200
    assert r.json()["ac"] == 18


def test_postup_fighter_asi(client_editor):
    r = client_editor.post("/api/postava/postup-moznosti", json={
        "data": {"tridy": [{"trida": "Fighter", "uroven": 3}],
                 "druh": "Human",
                 "atributy": {"STR": 16, "DEX": 12, "CON": 14, "INT": 10,
                              "WIS": 10, "CHA": 10}},
        "trida": "Fighter"})
    j = r.json()
    assert r.status_code == 200
    assert j["nova_uroven"] == 4 and j["asi"] is True
    assert j["hit_die"] == 10 and not j["vybirat_podtridu"]


def test_postup_wizard_podtrida(client_editor):
    r = client_editor.post("/api/postava/postup-moznosti", json={
        "data": {"tridy": [{"trida": "Wizard", "uroven": 2}],
                 "druh": "Human",
                 "atributy": {"STR": 8, "DEX": 12, "CON": 14, "INT": 16,
                              "WIS": 10, "CHA": 10}},
        "trida": "Wizard"})
    j = r.json()
    assert r.status_code == 200
    assert j["nova_uroven"] == 3 and j["vybirat_podtridu"]
    names = [s["nazev"] for s in j["podtridy"]]
    assert "Evoker" in names or len(names) >= 4
    assert j["sloty_po"] == [4, 2]


def test_postup_multiclass_prerekvizity(client_editor):
    # Fighter → Wizard bez INT 13 → nevyhovuje
    r = client_editor.post("/api/postava/postup-moznosti", json={
        "data": {"tridy": [{"trida": "Fighter", "uroven": 3}],
                 "druh": "Human",
                 "atributy": {"STR": 16, "DEX": 12, "CON": 14, "INT": 9,
                              "WIS": 10, "CHA": 10}},
        "trida": "Wizard"})
    j = r.json()
    assert j["prerekvizity"]["nova_trida"]["splneno"] is False
    assert j["prerekvizity"]["vyhovuje"] is False


def test_efekty_typy(client_editor):
    j = client_editor.get("/api/postava/efekty-typy").json()
    typy = {t["typ"] for t in j["typy"]}
    assert {"atribut", "ac_vzorec", "kouzlo", "zdroj", "bonus"} <= typy


def test_obsah_slucuje(client_editor):
    j = client_editor.get("/api/postava/obsah", params={"kind": "species"}).json()
    items = j["items"] if "items" in j else j
    names = {i["name"] for i in items}
    assert "Dwarf" in names


# ---------- přílohy ----------

@pytest.fixture()
def tmp_repo(monkeypatch, tmp_path):
    """Dočasné ROOT pro přílohy; entita 'Pokus.md' je přidána do DB a uklizena."""
    (tmp_path / "03_Mesta").mkdir()
    md = tmp_path / "03_Mesta" / "Mesto_Pokus.md"
    md.write_text("---\nmesto:\n  nazev: Pokus\n---\n\n# Pokus\r\nTělo\r\n", encoding="utf-8")
    for mod in (media_mod, pages_mod, importer_mod, mirror_mod):
        monkeypatch.setattr(mod, "ROOT", tmp_path)
    con = db.connect()
    con.execute(
        "INSERT OR REPLACE INTO entities(type,path,slug,name,data,status,tags,"
        "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        ("mesto", "03_Mesta/Mesto_Pokus.md", "Pokus", "Pokus",
         db.jdump({"nazev": "Pokus"}), "", "[]", db.now(), db.now()))
    con.commit()
    yield tmp_path
    importer_mod.delete_page("03_Mesta/Mesto_Pokus.md")


def test_priloha_upload_delete(client_editor, tmp_repo):
    r = client_editor.post("/api/media/prilohy",
                           params={"entita": "03_Mesta/Mesto_Pokus.md"},
                           files={"file": ("dopis.txt", io.BytesIO(b"ahoj"), "text/plain")})
    assert r.status_code == 200, r.text
    cesta = r.json()["cesta"]
    assert cesta.startswith("03_Mesta/prilohy/Pokus/")
    assert (tmp_repo / cesta).is_file()
    # záznam v entitě
    data = db.jload(db.connect().execute(
        "SELECT data FROM entities WHERE path='03_Mesta/Mesto_Pokus.md'"
    ).fetchone()["data"])
    assert data["prilohy"][0]["cesta"] == cesta
    # tělo .md zůstalo (frontmatter se přepsal, text zůstal)
    assert "Tělo" in (tmp_repo / "03_Mesta" / "Mesto_Pokus.md").read_text(encoding="utf-8")
    # stažení (text/plain inline + nosniff)
    g = client_editor.get("/api/media/prilohy/" + cesta)
    assert g.status_code == 200
    assert g.headers["x-content-type-options"] == "nosniff"
    assert "attachment" not in g.headers.get("content-disposition", "")
    # smazání
    d = client_editor.delete("/api/media/prilohy",
                             params={"entita": "03_Mesta/Mesto_Pokus.md", "cesta": cesta})
    assert d.status_code == 200
    assert not (tmp_repo / cesta).exists()
    data = db.jload(db.connect().execute(
        "SELECT data FROM entities WHERE path='03_Mesta/Mesto_Pokus.md'"
    ).fetchone()["data"])
    assert data["prilohy"] == []


def test_priloha_binarni_attachment(client_editor, tmp_repo):
    r = client_editor.post("/api/media/prilohy",
                           params={"entita": "03_Mesta/Mesto_Pokus.md"},
                           files={"file": ("data.bin", io.BytesIO(b"\x00\x01"), "application/octet-stream")})
    cesta = r.json()["cesta"]
    g = client_editor.get("/api/media/prilohy/" + cesta)
    assert g.status_code == 200
    assert "attachment" in g.headers["content-disposition"]
    assert g.headers["x-content-type-options"] == "nosniff"


def test_priloha_auth(client_anon, tmp_repo):
    # nepřihlášený: upload i download odmítnuty
    r = client_anon.post("/api/media/prilohy",
                         params={"entita": "03_Mesta/Mesto_Pokus.md"},
                         files={"file": ("a.txt", io.BytesIO(b"x"), "text/plain")})
    assert r.status_code in (401, 403)
    g = client_anon.get("/api/media/prilohy/03_Mesta/prilohy/Pokus/a.txt")
    assert g.status_code in (401, 403)


def test_priloha_tajne(client_editor, client_player, tmp_repo):
    r = client_editor.post("/api/media/prilohy",
                           params={"entita": "03_Mesta/Mesto_Pokus.md", "tajne": True},
                           files={"file": ("tajne.txt", io.BytesIO(b"dm"), "text/plain")})
    assert r.status_code == 200, r.text
    cesta = r.json()["cesta"]
    assert client_editor.get("/api/media/prilohy/" + cesta).status_code == 200
    assert client_player.get("/api/media/prilohy/" + cesta).status_code == 404


def test_priloha_traversal(client_editor, tmp_repo):
    r = client_editor.post("/api/media/prilohy",
                           params={"entita": "03_Mesta/Mesto_Pokus.md"},
                           files={"file": ("../../evil.txt", io.BytesIO(b"x"), "text/plain")})
    assert r.status_code == 200  # název se sanitizuje → uloží se jako evil.txt
    assert ".." not in r.json()["cesta"]
    g = client_editor.get("/api/media/prilohy/../Mesto_Pokus.md")
    assert g.status_code in (400, 404)


def test_repo_nevystavi_prilohy(client_anon, tmp_repo):
    # přílohy nejsou veřejné přes /repo ani když existují
    d = tmp_repo / "03_Mesta" / "prilohy" / "Pokus"
    d.mkdir(parents=True)
    (d / "x.png").write_bytes(b"\x89PNG")
    r = client_anon.get("/repo/03_Mesta/prilohy/Pokus/x.png")
    assert r.status_code == 404


def test_priloha_svg_jako_attachment(client_editor, tmp_repo):
    r = client_editor.post("/api/media/prilohy",
                           params={"entita": "03_Mesta/Mesto_Pokus.md"},
                           files={"file": ("x.svg", io.BytesIO(b"<svg/>"), "image/svg+xml")})
    cesta = r.json()["cesta"]
    g = client_editor.get("/api/media/prilohy/" + cesta)
    assert g.status_code == 200
    assert "attachment" in g.headers["content-disposition"]


@pytest.mark.parametrize(("data", "strength"), [
    ({"atributy": {"STR": 10}, "atributy_zaklad": {"STR": 16, "DEX": 14},
      "bonusy_pozadi": {"STR": 2}, "postup": [{"uroven": 4, "asi": {"STR": 1}}]}, 19),
    ({"atributy": {"STR": 19, "DEX": 14}}, 19),
])
def test_character_catalog_matches_character_sheet_abilities(client_anon, data, strength):
    from app import charsheet

    stored = "atributy_zaklad" if data.get("atributy_zaklad") else "atributy"
    data = {**data, stored: {**dict.fromkeys(charsheet.AB, 10), **data[stored]}}
    path = "04_Postavy/Postava_Katalogovy_Test.md"
    con = db.connect()
    con.execute("INSERT INTO entities(type,path,slug,name,data,status,tags,"
                "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                ("postava", path, "Katalogovy_Test", "Katalogový test", db.jdump(data),
                 "", "[]", db.now(), db.now()))
    con.commit()
    try:
        row = client_anon.get("/api/catalog/postavy", params={"q": "Katalogový test"}).json()["items"][0]
        assert row["atributy"]["STR"] == strength
        assert row["atributy"] == charsheet.compute(data)["atributy"]
    finally:
        con.execute("DELETE FROM entities WHERE path=?", (path,))
        con.commit()


def test_character_catalog_loads_rules_once_and_sorts_missing_abilities_last(client_anon, monkeypatch):
    from collections import Counter
    from importlib import import_module

    engine = import_module("app.engine.compute")
    original = engine.rules_rows
    loads = Counter()

    def rules_rows(kind):
        loads[kind] += 1
        return original(kind)

    monkeypatch.setattr(engine, "rules_rows", rules_rows)
    rows = {
        "KatalogSilny": {"atributy": {"STR": 16, "DEX": None}},
        "KatalogSlaby": {"atributy_zaklad": {"STR": 12}, "bonusy_pozadi": {"STR": 2}},
        "KatalogVybaveny": {"vybava": [{"predmet": "Gauntlets of Ogre Power", "vybaveno": True, "naladeno": True}]},
        "KatalogKoncept": {"tridy": [{}]},
    }
    con = db.connect()
    paths = {name: f"04_Postavy/Postava_{name}.md" for name in rows}
    con.executemany("INSERT INTO entities(type,path,slug,name,data,status,tags,"
                    "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                    [("postava", paths[name], name, name, db.jdump(data), "", "[]", db.now(), db.now())
                     for name, data in rows.items()])
    con.commit()
    try:
        for order, scores in [("asc", [14, 16, 19]), ("desc", [19, 16, 14])]:
            loads.clear()
            response = client_anon.get("/api/catalog/postavy", params={
                "q": "Katalog", "sort": "atributy.STR", "order": order,
            })
            items = response.json()["items"]
            assert [item["atributy"] for item in items] == [{"STR": n} for n in scores] + [None]
            assert loads == dict.fromkeys(("class", "species", "subclass", "feat", "spell", "background", "item"), 1)
        assert engine.compute(rows["KatalogVybaveny"])["atributy"]["STR"] == 19
    finally:
        con.executemany("DELETE FROM entities WHERE path=?", [(path,) for path in paths.values()])
        con.commit()


def test_prune_stale_rows():
    """Indexovaný řádek k neexistujícímu souboru se při prune smaže."""
    from app.ingest import importer
    con = db.connect()
    fake = "04_Postavy/NPC/Postava_PruneStale_Test.md"
    con.execute("REPLACE INTO pages(path,type,folder,title,status,secret,has_dm,"
                "plaintext,toc,meta,mtime,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                (fake, "postava", "04_Postavy", "Stale", "", 0, 0, "", "[]", "{}", 0, db.now()))
    con.execute("INSERT INTO entities(type,path,slug,name,data,status,tags,"
                "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                ("postava", fake, "PruneStale_Test", "Stale", "{}", "", "[]",
                 db.now(), db.now()))
    con.commit()
    assert importer.prune_stale() >= 1
    assert not con.execute("SELECT 1 FROM pages WHERE path=?", (fake,)).fetchone()
    assert not con.execute("SELECT 1 FROM entities WHERE path=?", (fake,)).fetchone()


def test_upload_unique_does_not_overwrite(client_editor, tmp_repo):
    """unique=1: kolize jména s jiným obsahem → -2, -3, …; stejný obsah → reuse."""
    d = "06_Knihy_a_Dokumenty/obrazky"
    r1 = client_editor.post("/api/media/upload", params={"dir": d, "unique": "1"},
                            files={"file": ("handout.png", io.BytesIO(b"AAA"), "image/png")})
    assert r1.status_code == 200, r1.text
    p1 = r1.json()["path"]
    r2 = client_editor.post("/api/media/upload", params={"dir": d, "unique": "1"},
                            files={"file": ("handout.png", io.BytesIO(b"BBB"), "image/png")})
    assert r2.status_code == 200, r2.text
    p2 = r2.json()["path"]
    assert p2 != p1 and "-2.png" in p2
    # původní soubor zůstal beze změny
    assert (tmp_repo / p1).read_bytes() == b"AAA"
    assert (tmp_repo / p2).read_bytes() == b"BBB"
    # třetí obsah → -3
    r3 = client_editor.post("/api/media/upload", params={"dir": d, "unique": "1"},
                            files={"file": ("handout.png", io.BytesIO(b"CCC"), "image/png")})
    assert "-3.png" in r3.json()["path"]
    # stejný obsah → stejné jméno
    r4 = client_editor.post("/api/media/upload", params={"dir": d, "unique": "1"},
                            files={"file": ("handout.png", io.BytesIO(b"AAA"), "image/png")})
    assert r4.json()["path"] == p1
    # bez unique → přepíše (výchozí chování)
    r5 = client_editor.post("/api/media/upload", params={"dir": d},
                            files={"file": ("handout.png", io.BytesIO(b"ZZZ"), "image/png")})
    assert r5.json()["path"] == p1
    assert (tmp_repo / p1).read_bytes() == b"ZZZ"
