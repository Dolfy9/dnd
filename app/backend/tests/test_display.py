"""Obrazovka hráčů: player-safe výstup, WS fan-out, oprávnění."""
import asyncio

import pytest
from fastapi.testclient import TestClient
from fastapi import Request

from app import db, security
from app.api import battles as battles_mod
from app.main import app
from app.ws import hub


def _fake_user(request: Request):
    role = request.headers.get("x-test-role", "editor")
    return {"login": "t_" + role, "name": role, "role": role, "csrf": "x"}


@pytest.fixture(autouse=True)
def _auth_override():
    app.dependency_overrides[security.user] = _fake_user
    app.dependency_overrides[security.optional] = _fake_user
    yield
    app.dependency_overrides.clear()


@pytest.fixture()
def editor():
    c = TestClient(app)
    c.headers["x-test-role"] = "editor"
    return c


@pytest.fixture()
def player():
    c = TestClient(app)
    c.headers["x-test-role"] = "player"
    return c


@pytest.fixture(autouse=True)
def _no_mirror(monkeypatch):
    monkeypatch.setattr(battles_mod, "_mirror", lambda *args: None)


def _mk_battle(client, name="Test Display Battle") -> str:
    r = client.post("/api/battles", json={"name": name})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _mk_state():
    return {"nazev": "T", "stav_boje": {
        "round": 2, "turn": 0, "ord": ["a", "b", "c"],
        "tok": [
            {"id": "a", "nazev": "Hero", "side": "druzina", "hp": 20, "max": 20, "ac": 15},
            {"id": "b", "nazev": "Goblin", "side": "nepratele", "hp": 3, "max": 7, "tmp": 2,
             "pj_note": "tajné", "saves": {"DEX": 2}},
            {"id": "c", "nazev": "Skrytý", "side": "nepratele", "hp": 9, "max": 9, "skryty": True},
        ],
        "log": [
            {"k": 1, "c": "10:00", "kdo": "Hero", "typ": "attack", "t": "zásah"},
            {"k": 1, "c": "10:00", "kdo": "PJ", "typ": "system", "t": "dm tajné", "pj": True},
        ],
        "lights": [{"id": "pub", "anchor": [1, 1]}, {"id": "dm", "anchor": [2, 2], "dmOnly": True}],
        "eco": {}, "zones": [], "fx": [],
    }, "dm_notes": "super tajné"}


def _page(editor, path="01_Svet/Test_Promitana.md", body=None, tajne=False):
    from app.config import ROOT
    file = ROOT / path
    file.parent.mkdir(parents=True, exist_ok=True)
    fm = "---\ntajne: true\n---\n" if tajne else ""
    file.write_text(fm + (body or "# Veřejná stránka\n\nText pro hráče.\n\n## Pro DM\n\nTajné!\n"), encoding="utf-8")
    return path


def _put(editor, content, sid="hlavni"):
    return editor.put(f"/api/display/{sid}", json=content)


def test_hlavni_autocreated_and_undeletable(editor):
    r = editor.get("/api/display/hlavni")
    assert r.status_code == 200, r.text
    assert r.json()["name"] == "Hlavní obrazovka"
    assert r.json()["content"]["mode"] == "prazdna"
    assert editor.delete("/api/display/hlavni").status_code == 400


def test_screen_crud(editor):
    r = editor.post("/api/display", json={"name": "Druhá Obrazovka"})
    assert r.status_code == 200, r.text
    sid = r.json()["id"]
    assert sid == "druha-obrazovka"
    # deduplikace
    r2 = editor.post("/api/display", json={"name": "Druhá Obrazovka"})
    assert r2.json()["id"] != sid
    listed = editor.get("/api/display").json()["screens"]
    assert {s["id"] for s in listed} >= {"hlavni", sid}
    assert all("connected" in s for s in listed)
    assert editor.delete(f"/api/display/{sid}").status_code == 200
    assert editor.get(f"/api/display/{sid}").status_code == 404


def test_projected_battle_is_player_safe_for_dm(editor):
    bid = _mk_battle(editor)
    editor.put(f"/api/battles/{bid}/state", json={"state": _mk_state(), "version": 0})
    r = _put(editor, {"mode": "boj", "battle_id": bid, "options": {"hp": True}})
    assert r.status_code == 200, r.text
    # DM vidí plný stav přes /api/battles
    full = editor.get(f"/api/battles/{bid}").json()["state"]["stav_boje"]
    assert len(full["tok"]) == 3
    # obrazovka vrací player_view i pro DM cookie, i pro nesdílený boj
    resp = editor.get("/api/display/hlavni/battle")
    assert resp.status_code == 200, resp.text
    sb = resp.json()["state"]["stav_boje"]
    ids = [t["id"] for t in sb["tok"]]
    assert ids == ["a", "b"]  # skrytý žeton chybí
    goblin = next(t for t in sb["tok"] if t["id"] == "b")
    for k in ("hp", "max", "tmp", "saves", "pj_note"):
        assert k not in goblin
    assert goblin["hp_stav"]
    assert {l["kdo"] for l in sb["log"]} == {"Hero"}  # pj log pryč
    assert [l["id"] for l in sb["lights"]] == ["pub"]  # dmOnly světlo pryč
    assert "dm_notes" not in resp.json()["state"]
    assert sb["ord"] == ["a", "b"] and sb["turn"] == 0  # přeindexováno
    editor.delete(f"/api/battles/{bid}")


def test_battle_404_when_not_projected(editor):
    _put(editor, {"mode": "prazdna"})
    assert editor.get("/api/display/hlavni/battle").status_code == 404
    _put(editor, {"mode": "text", "text": "ahoj"})
    assert editor.get("/api/display/hlavni/battle").status_code == 404


def test_player_get_but_not_write(editor, player):
    bid = _mk_battle(editor)
    editor.put(f"/api/battles/{bid}/state", json={"state": _mk_state(), "version": 0})
    _put(editor, {"mode": "boj", "battle_id": bid})
    assert player.get("/api/display/hlavni").status_code == 200
    assert player.get("/api/display/hlavni/battle").status_code == 200
    assert player.put("/api/display/hlavni", json={"mode": "prazdna"}).status_code == 403
    assert player.patch("/api/display/hlavni", json={"curtain": True}).status_code == 403
    assert player.get("/api/display").status_code == 403
    assert player.post("/api/display", json={"name": "X"}).status_code == 403
    editor.delete(f"/api/battles/{bid}")


def test_validation(editor):
    assert _put(editor, {"mode": "boj", "battle_id": "neexistuje"}).status_code == 422
    _page(editor, "01_Svet/Test_Tajna.md", tajne=True)
    r = _put(editor, {"mode": "stranka", "page_path": "01_Svet/Test_Tajna.md"})
    assert r.status_code == 422 and "Tajnou" in r.json()["detail"]
    assert _put(editor, {"mode": "stranka", "page_path": "01_Svet/Neexistuje.md"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": ""}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "javascript:alert(1)"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "data:image/png;base64,xx"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "../outside.png"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "01_Svet/prilohy/x.png"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "01_Svet/x.txt"}).status_code == 422
    assert _put(editor, {"mode": "obrazek", "image": "01_Svet/chybi.png"}).status_code == 422
    # neznámé klíče
    r = _put(editor, {"mode": "prazdna", "dm_secret_field": 1})
    assert r.status_code == 422


def test_stranka_resolved_without_dm_section(editor):
    _page(editor)
    r = _put(editor, {"mode": "stranka", "page_path": "01_Svet/Test_Promitana"})
    assert r.status_code == 200, r.text
    screen = editor.get("/api/display/hlavni").json()
    assert screen["resolved"]["title"]
    html = screen["resolved"]["html"]
    assert "Text pro hráče" in html
    assert "Tajné!" not in html
    assert "Pro DM" not in html


def test_text_and_image_resolved(editor):
    _put(editor, {"mode": "text", "text": "# Nadpis\n\nOdstavec."})
    assert "Nadpis" in editor.get("/api/display/hlavni").json()["resolved"]["html"]
    from app.config import ROOT
    img = ROOT / "01_Svet/test_obrazek.png"
    img.write_bytes(b"\x89PNG\r\n\x1a\n")
    r = _put(editor, {"mode": "obrazek", "image": "01_Svet/test_obrazek.png"})
    assert r.status_code == 200, r.text
    assert editor.get("/api/display/hlavni").json()["resolved"]["src"] == "/repo/01_Svet/test_obrazek.png"
    r = _put(editor, {"mode": "obrazek", "image": "https://example.com/x.png"})
    assert r.status_code == 200
    assert editor.get("/api/display/hlavni").json()["resolved"]["src"] == "https://example.com/x.png"


def test_put_broadcasts_display_channel(editor, monkeypatch):
    sent = []
    async def fake(channel, event, data):
        sent.append((channel, event, data))
    monkeypatch.setattr(hub, "broadcast", fake)
    r = _put(editor, {"mode": "prazdna"})
    assert r.status_code == 200
    assert sent == [("display:hlavni", "state", {"version": r.json()["version"]})]


def test_patch_merges_and_broadcasts(editor, monkeypatch):
    _put(editor, {"mode": "text", "title": "T", "text": "body"})
    sent = []
    async def fake(channel, event, data):
        sent.append((channel, event))
    monkeypatch.setattr(hub, "broadcast", fake)
    r = editor.patch("/api/display/hlavni", json={"curtain": True})
    assert r.status_code == 200
    c = editor.get("/api/display/hlavni").json()["content"]
    assert c["curtain"] is True and c["mode"] == "text" and c["title"] == "T" and c["text"] == "body"
    assert ("display:hlavni", "state") in sent


def test_battle_state_fans_out_to_projecting_screens_only(editor, monkeypatch):
    bid = _mk_battle(editor)
    bid2 = _mk_battle(editor, "Test Display Battle Dva")
    _put(editor, {"mode": "boj", "battle_id": bid})
    editor.post("/api/display", json={"name": "Jina"})
    other = editor.get("/api/display").json()["screens"]
    other_sid = next(s["id"] for s in other if s["id"] not in ("hlavni",))
    _put(editor, {"mode": "boj", "battle_id": bid2}, sid=other_sid)
    sent = []
    async def fake(channel, event, data):
        sent.append((channel, event))
    monkeypatch.setattr(hub, "broadcast", fake)
    editor.put(f"/api/battles/{bid}/state", json={"state": _mk_state(), "version": 0})
    assert ("display:hlavni", "battle") in sent
    assert (f"display:{other_sid}", "battle") not in sent
    editor.delete(f"/api/battles/{bid}")
    editor.delete(f"/api/battles/{bid2}")
    editor.delete(f"/api/display/{other_sid}")


def test_patch_works_when_target_became_secret(editor):
    """Opona/scroll/options musí projít i když promítaná stránka mezitím ztajnila."""
    path = _page(editor, "01_Svet/Test_Kesne_Ztajni.md")
    r = _put(editor, {"mode": "stranka", "page_path": path})
    assert r.status_code == 200, r.text
    # stránka ztajní (front matter flag bez reindexu → fallback čte soubor)
    _page(editor, "01_Svet/Test_Kesne_Ztajni.md", tajne=True)
    r = editor.patch("/api/display/hlavni", json={"curtain": True})
    assert r.status_code == 200, r.text
    c = editor.get("/api/display/hlavni").json()["content"]
    assert c["curtain"] is True and c["mode"] == "stranka"
    # resolved je prázdný → displej zobrazí prázdnou obrazovku
    assert editor.get("/api/display/hlavni").json()["resolved"] == {}
    # ale PATCH referenčního pole stále validuje
    assert editor.patch("/api/display/hlavni",
                        json={"page_path": "01_Svet/Test_Tajna.md"}).status_code == 422
    _put(editor, {"mode": "prazdna"})


def test_stranka_no_autolink_to_secret_entity(editor):
    """Autolinky v promítané stránce nesmí odkazovat na tajné entity."""
    from app.config import ROOT
    con = db.connect()
    secret_path = "05_Entity/Tajny_Demon.md"
    (ROOT / secret_path).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / secret_path).write_text("---\ntajne: true\n---\n# Tajný Démon\n", encoding="utf-8")
    con.execute("INSERT OR REPLACE INTO entities(type,path,slug,name,data) VALUES('test',?,?,?,?)",
                (secret_path, "tajny-demon", "Tajný Démon", "{}"))
    con.execute("INSERT OR REPLACE INTO pages(path,title,secret,type) VALUES(?,?,1,'stranka')",
                (secret_path, "Tajný Démon"))
    page_path = _page(editor, "01_Svet/Test_Mentions.md",
                      "# Veřejná\n\nV příběhu vystupuje Tajný Démon jako zlá postava.\n")
    con.execute("INSERT OR REPLACE INTO links(src,dst,kind) VALUES(?,?,'mention')",
                (page_path, secret_path))
    con.commit()
    r = _put(editor, {"mode": "stranka", "page_path": page_path})
    assert r.status_code == 200, r.text
    html = editor.get("/api/display/hlavni").json()["resolved"]["html"]
    # text zůstane, ale nesmí vzniknout odkaz na tajnou entitu
    assert "Tajný Démon" in html
    assert secret_path.replace(".md", "") not in html
    assert "href" not in html.split("Tajný Démon")[0][-20:]


class _FakeWS:
    def __init__(self):
        self.sent = []
        self.cookies = {}

    async def send_text(self, msg):
        self.sent.append(msg)


def test_preview_subscriptions_not_counted():
    """Hub.count() nepočítá náhledové (preview) odběry a presence se vysílá jen pro reálné displeje."""
    from app.ws import Hub
    h = Hub()
    real, prev = _FakeWS(), _FakeWS()
    asyncio.run(h.subscribe(real, "display:hlavni"))
    assert h.count("display:hlavni") == 1
    # skutečný sub → presence broadcast s connected=1
    assert any('"presence"' in m and '"connected": 1' in m for m in real.sent)
    asyncio.run(h.subscribe(prev, "display:hlavni", preview=True))
    assert h.count("display:hlavni") == 1  # náhled se nepočítá
    asyncio.run(h.disconnect(real))
    assert h.count("display:hlavni") == 0
    # náhled dostal presence s connected=0 po odpojení displeje
    assert any('"presence"' in m and '"connected": 0' in m for m in prev.sent)
    asyncio.run(h.disconnect(prev))
    assert h.count("display:hlavni") == 0


def test_camera_relay_routing_and_validation(editor, monkeypatch):
    """Editorova kamera → jen obrazovky promítající ten boj v režimu 'pj'; nevalidní rect ignorováno."""
    from app.api import display as d
    bid, bid2 = _mk_battle(editor, "Cam Battle"), _mk_battle(editor, "Cam Battle 2")
    _put(editor, {"mode": "boj", "battle_id": bid, "options": {"camera": "pj"}})
    editor.post("/api/display", json={"name": "Druha"})
    other = next(s["id"] for s in editor.get("/api/display").json()["screens"] if s["id"] != "hlavni")
    _put(editor, {"mode": "boj", "battle_id": bid, "options": {"camera": "cela"}}, sid=other)
    sent = []
    async def fake(channel, event, data):
        sent.append((channel, event, data))
    monkeypatch.setattr(hub, "broadcast", fake)
    rect = {"cx": 10.5, "cy": 7.5, "w": 30, "h": 20}
    assert asyncio.run(d.handle_camera(battle=bid, rect=rect)) is True
    assert sent == [("display:hlavni", "camera", {"target": f"boj:{bid}", "battle": bid, "rect": rect})]
    assert d.last_camera[f"boj:{bid}"] == rect
    # nevalidní rect → ignorováno, last_camera zůstane
    assert asyncio.run(d.handle_camera(battle=bid, rect={"cx": 0, "cy": 0, "w": -5, "h": 10})) is False
    for bad in ({"cx": "x", "cy": 0, "w": 1, "h": 1}, {"cx": 0}, "neco", None):
        assert asyncio.run(d.handle_camera(battle=bid, rect=bad)) is False
    assert asyncio.run(d.handle_camera(battle="../path", rect=rect)) is False
    # právě jeden cíl: battle i map najednou (nebo nic) → ignorováno
    assert asyncio.run(d.handle_camera(battle=bid, map_="m1", rect=rect)) is False
    assert asyncio.run(d.handle_camera(rect=rect)) is False
    assert d.last_camera[f"boj:{bid}"] == rect
    # /battle vrací poslední kameru
    b = editor.get("/api/display/hlavni/battle").json()
    assert b["camera"] == rect
    # jiná obrazovka (cela) nic nedostala; cache po PUT aktualizovaná
    sent.clear()
    _put(editor, {"mode": "boj", "battle_id": bid2, "options": {"camera": "pj"}}, sid=other)
    asyncio.run(d.handle_camera(battle=bid2, rect=rect))
    assert sent[-1] == (f"display:{other}", "camera", {"target": f"boj:{bid2}", "battle": bid2, "rect": rect})
    assert not any(s[0] == "display:hlavni" and s[1] == "camera" for s in sent)
    editor.delete(f"/api/battles/{bid}")
    editor.delete(f"/api/battles/{bid2}")
    editor.delete(f"/api/display/{other}")
    d.last_camera.clear()


def test_camera_age_in_screen_out(editor):
    """GET /api/display/{sid} hlásí stáří kamery PJ pro promítaný boj."""
    from app.api import display as d
    bid = _mk_battle(editor, "Age Battle")
    _put(editor, {"mode": "boj", "battle_id": bid, "options": {"camera": "pj"}})
    d.last_camera_at.pop(f"boj:{bid}", None)
    assert editor.get("/api/display/hlavni").json()["camera_age"] is None
    asyncio.run(d.handle_camera(battle=bid, rect={"cx": 1, "cy": 2, "w": 10, "h": 10}))
    out = editor.get("/api/display/hlavni").json()
    assert out["camera_age"] is not None and 0 <= out["camera_age"] < 5
    assert out["camera"] == {"cx": 1, "cy": 2, "w": 10, "h": 10}
    editor.delete(f"/api/battles/{bid}")
    d.last_camera.clear(); d.last_camera_at.clear()


TEST_MAP_ID = "octowerin-ulicka"  # testovací mapa z conftest repa


def test_mapa_mode_and_camera(editor, monkeypatch):
    """Režim mapa: validace mapy, resolved, kamera 'mapa:<id>' → jen mapa obrazovky."""
    from app.api import display as d
    mid = TEST_MAP_ID
    assert _put(editor, {"mode": "mapa", "map_id": mid, "options": {"camera": "pj"}}).status_code == 200
    out = editor.get("/api/display/hlavni").json()
    assert out["resolved"]["map_id"] == mid and out["resolved"]["name"]
    assert _put(editor, {"mode": "mapa", "map_id": "neni"}).status_code == 422
    sent = []
    async def fake(channel, event, data):
        sent.append((channel, event, data))
    monkeypatch.setattr(hub, "broadcast", fake)
    rect = {"cx": 4, "cy": 3, "w": 12, "h": 8}
    assert asyncio.run(d.handle_camera(map_=mid, rect=rect)) is True
    assert sent == [("display:hlavni", "camera", {"target": f"mapa:{mid}", "rect": rect})]
    assert d.last_camera[f"mapa:{mid}"] == rect
    out = editor.get("/api/display/hlavni").json()
    assert out["camera"] == rect and out["camera_age"] is not None
    # boj cam nemá na mapa obrazovku vliv
    sent.clear()
    asyncio.run(d.handle_camera(battle="neco", rect=rect))
    assert not sent
    _put(editor, {"mode": "prazdna"})
    d.last_camera.clear(); d.last_camera_at.clear()


def test_battle_hp_stripped_when_option_off(editor):
    """options.hp=False → /battle žetony bez hp/max/tmp/hp_stav/ds; True → původní chování."""
    bid = _mk_battle(editor, "HP Battle")
    editor.put(f"/api/battles/{bid}/state", json={"state": _mk_state(), "version": 0})
    _put(editor, {"mode": "boj", "battle_id": bid, "options": {"hp": False}})
    toks = editor.get("/api/display/hlavni/battle").json()["state"]["stav_boje"]["tok"]
    for t in toks:
        for k in ("hp", "max", "tmp", "hp_stav", "ds"):
            assert k not in t, k
    _put(editor, {"mode": "boj", "battle_id": bid, "options": {"hp": True}})
    toks = editor.get("/api/display/hlavni/battle").json()["state"]["stav_boje"]["tok"]
    party = [t for t in toks if t.get("side") == "druzina"]
    assert party and all("hp" in t and "max" in t for t in party)
    assert all("hp_stav" in t for t in toks if t.get("side") != "druzina")
    editor.delete(f"/api/battles/{bid}")
    _put(editor, {"mode": "prazdna"})


def test_build_header_and_endpoint(editor):
    """Odpovědi /api/* nesou X-Montelien-Build; /api/build vrací stejné id."""
    r = editor.get("/api/health")
    assert r.headers.get("x-montelien-build")
    b = editor.get("/api/build").json()["build"]
    assert b == r.headers["x-montelien-build"] and len(b) >= 3
