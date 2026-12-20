"""Bojové mapy API: CRUD, upload obrázku, byte-identický round-trip, player filtr."""
import json
import threading
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from fastapi import Request, WebSocketDisconnect

from app import db, security
from app.api import battle_maps, map_api
from app.ingest import importer
from app.main import app
from app.config import COOKIE_NAME, ROOT

JSON_F = ROOT / "11_Mapy" / "bojove_mapy.json"


def _fake_user(request: Request):
    role = request.headers.get("x-test-role", "editor")
    return {"login": "t_" + role, "name": role, "role": role, "csrf": "x"}


@pytest.fixture(autouse=True)
def _auth_override():
    app.dependency_overrides[security.user] = _fake_user
    app.dependency_overrides[security.optional] = _fake_user
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def editor():
    c = TestClient(app)
    c.headers["x-test-role"] = "editor"
    return c


@pytest.fixture
def player():
    c = TestClient(app)
    c.headers["x-test-role"] = "player"
    return c


@pytest.fixture
def tmp_map(editor):
    r = editor.post("/api/map/bojove", json={"nazev": "Test Mapa X", "mrizka": ["....", ".##.", "...."]})
    assert r.status_code == 200, r.text
    mid = r.json()["id"]
    yield mid
    editor.delete(f"/api/map/bojove/{mid}")


def test_crud(editor, tmp_map):
    mid = tmp_map
    r = editor.get("/api/map/data")
    m = next(x["data"] for x in r.json()["bojove_mapy"] if x["id"] == mid)
    assert m["nazev"] == "Test Mapa X"
    # update — přidej zeď a poznámku
    r = editor.put(f"/api/map/bojove/{mid}", json={
        "steny": [{"id": "w1", "a": [1, 0], "b": [1, 1], "typ": "secret"}],
        "poznamky": [{"id": "n1", "x": 0, "y": 0, "text": "tajné"}],
        "objekty": [{"id": "o1", "asset": "strom", "x": 1, "y": 1, "w": 1, "h": 1, "dmOnly": True},
                    {"id": "o2", "asset": "strom", "x": 2, "y": 1, "w": 1, "h": 1}],
    })
    assert r.status_code == 200, r.text
    assert r.json()["mapa"]["steny"][0]["typ"] == "secret"
    # duplikat
    r = editor.post(f"/api/map/bojove/{mid}/duplikat")
    dup = r.json()["id"]
    assert dup != mid
    editor.delete(f"/api/map/bojove/{dup}")
    # delete
    r = editor.delete(f"/api/map/bojove/{mid}")
    assert r.status_code == 200
    r = editor.get("/api/map/data")
    assert not any(x["id"] == mid for x in r.json()["bojove_mapy"])


def test_battle_dependencies_prevent_map_deletion(editor, player, tmp_map):
    created = editor.post("/api/battles", json={"name": "Boj s mapou", "map_ref": tmp_map})
    assert created.status_code == 200, created.text
    bid = created.json()["id"]
    url = f"/api/map/bojove/{tmp_map}"
    try:
        assert editor.get(f"{url}/zavislosti").json() == {"boje": [{"id": bid, "name": "Boj s mapou"}]}
        assert player.get(f"{url}/zavislosti").status_code == 403
        assert editor.delete(url).status_code == 409
        assert any(row["id"] == tmp_map for row in editor.get("/api/map/data").json()["bojove_mapy"])
    finally:
        editor.delete(f"/api/battles/{bid}")
    assert editor.get(f"{url}/zavislosti").json() == {"boje": []}


def test_basic_scene_shares_only_public_map_and_tokens(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}"
    updated = editor.put(url, json={
        "mlha": {"on": True},
        "poznamky": [{"text": "Důvěrné"}],
        "stretnuti": {"id": "tajné"},
        "objekty": [{"id": "private", "dmOnly": True}, {"id": "public"}],
    })
    assert updated.status_code == 200
    public_map = editor.get(f"{url}/zakladni/mapa").json()
    assert player.get(f"{url}/zakladni/mapa").json() == public_map
    assert {"mlha", "poznamky", "stretnuti"}.isdisjoint(public_map)
    assert public_map["objekty"] == [{"id": "public"}]

    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    scene = f"{url}/zakladni"
    channel = f"basic-map:{tmp_map}"
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json() == {"channel": channel, "event": "subscribed"}
        added = editor.post(scene, json={"op": "add", "name": "  Stráž ", "x": 1, "y": 1, "hp": 40}).json()
        token, = added["tokens"]
        tid = token["id"]
        assert token == {"id": tid, "name": "Stráž", "color": "#356e8d", "terrain": [1, 1]}
        assert socket.receive_json() == {"channel": channel, "event": "tokens", "data": added}
        assert player.get(scene).json() == added
        assert player.post(scene, json={"op": "move", "id": tid, "x": 4, "y": 0}).status_code == 422
        assert player.post(scene, json={"op": "move", "id": tid, "x": 3, "y": 2}).json()["version"] == 2
        assert player.post(scene, json={"op": "rename", "id": tid, "name": "Hrdina"}).json()["version"] == 3
        assert editor.get(scene).json() == {
            "tokens": [{**token, "terrain": [3, 2], "name": "Hrdina"}], "version": 3,
        }
        assert player.post(scene, json={"op": "remove", "id": tid}).json() == {"tokens": [], "version": 4}
        assert player.put(url, json={"nazev": "Ne"}).status_code == 403

    assert editor.delete(url).status_code == 200
    assert player.get(scene).status_code == 404
    assert db.connect().execute("SELECT 1 FROM basic_map_scenes WHERE map_id=?", (tmp_map,)).fetchone() is None


@pytest.mark.parametrize("revoke", ["disable", "logout", "expire"])
def test_basic_scene_stops_broadcasting_to_revoked_session(editor, player, tmp_map, revoke):
    con = db.connect()
    user_id = con.execute(
        "INSERT INTO users(login,name,pass_hash,role,created_at) VALUES(?,?,?,?,?)",
        (f"basic-revoke-{revoke}", "Hráč", "", "player", db.now()),
    ).lastrowid
    con.commit()
    token, _ = security.create_session(user_id)
    player.cookies.set(COOKIE_NAME, token)
    url = f"/api/map/bojove/{tmp_map}/zakladni"
    channel = f"basic-map:{tmp_map}"
    try:
        with player.websocket_connect("/api/ws") as socket:
            socket.send_json({"op": "sub", "channel": channel})
            assert socket.receive_json() == {"channel": channel, "event": "subscribed"}
            first = {"op": "add", "name": "Stráž", "x": 1, "y": 1}
            assert editor.post(url, json=first).status_code == 200
            assert socket.receive_json()["event"] == "tokens"

            if revoke == "disable":
                con.execute("UPDATE users SET disabled=1 WHERE id=?", (user_id,))
            elif revoke == "expire":
                con.execute("UPDATE sessions SET expires=0 WHERE token=?", (token,))
            else:
                security.drop_session(token)
            con.commit()
            assert security.get_user(token) is None

            assert editor.post(url, json={**first, "name": "Nový žeton"}).status_code == 200
            with pytest.raises(WebSocketDisconnect) as closed:
                socket.receive_json()
            assert closed.value.code == 4401
    finally:
        security.drop_session(token)
        con.execute("DELETE FROM users WHERE id=?", (user_id,))
        con.commit()


def test_reset_clears_tokens_and_syncs_the_shared_scene(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}/zakladni"
    assert editor.post(url, json={"op": "add", "name": "Stráž", "x": 0, "y": 0}).status_code == 200
    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    channel = f"basic-map:{tmp_map}"
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json()["event"] == "subscribed"
        scene = editor.post(url, json={"op": "reset"}).json()
        assert scene == {"tokens": [], "version": 2}
        assert socket.receive_json() == {"channel": channel, "event": "tokens", "data": scene}
    assert player.get(url).json() == scene


def test_basic_token_portraits_use_the_existing_catalog(editor, player, tmp_map, tmp_path, monkeypatch):
    monkeypatch.setattr(battle_maps, "ROOT", tmp_path)
    portrait = "13_Druhy/obrazky/Druh_Elf.webp"
    file = tmp_path / portrait
    file.parent.mkdir(parents=True)
    file.write_bytes(b"portrait")
    file.with_name("Druh_Elf.thumb.webp").write_bytes(b"thumbnail")
    catalog = player.get("/api/map/bojove/zakladni/portrety").json()
    assert catalog == {"Druhy": [{"path": portrait, "name": "Elf"}], "Povolání": [], "Bestiář": [], "Žetony": []}
    url = f"/api/map/bojove/{tmp_map}/zakladni"
    operation = {"op": "add", "name": "Stráž", "x": 0, "y": 0}
    assert editor.post(url, json={**operation, "portrait": "https://example.com/a.webp"}).status_code == 422
    token, = editor.post(url, json={**operation, "portrait": portrait}).json()["tokens"]
    assert token["portrait"] == portrait
    renamed, = editor.post(url, json={"op": "rename", "id": token["id"], "name": "Průzkumník"}).json()["tokens"]
    assert renamed["portrait"] == portrait
    editor.post(url, json={"op": "rename", "id": token["id"], "name": "Průzkumník", "portrait": None})
    assert "portrait" not in player.get(url).json()["tokens"][0]


def test_basic_colocated_light_and_fire_toggle_as_one(editor, player, tmp_map):
    url = f"/api/map/bojove/{tmp_map}"
    light = {"id": "torch", "x": 2, "y": 1, "bright": 10, "dim": 5}
    fire = {"id": "fire", "x": 2, "y": 1, "asset": "brasier", "w": 1, "h": 1, "anim": "ohen", "zap": False}
    assert editor.put(url, json={"svetla": [light, {**light, "id": "other", "x": 3}],
                                 "objekty": [fire, {**fire, "id": "private", "dmOnly": True}]}).status_code == 200
    scene = f"{url}/zakladni"
    assert player.post(scene, json={"op": "toggle-source", "id": "fire"}).json()["fixtures"]["sources"] == {
        "torch": False, "fire": False,
    }
    assert player.post(scene, json={"op": "toggle-source", "id": "torch"}).json()["fixtures"]["sources"] == {
        "torch": True, "fire": True,
    }


def test_basic_environment_is_dm_only_persisted_and_shared(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}/zakladni"
    weather = {"op": "set-weather", "weather": "dest"}
    daytime = {"op": "set-daytime", "daytime": "night"}
    assert player.post(url, json=weather).status_code == 403
    assert player.post(url, json=daytime).status_code == 403
    assert editor.post(url, json={**weather, "weather": "unknown"}).status_code == 422
    assert player.get(url).json() == {"tokens": [], "version": 0}
    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    channel = f"basic-map:{tmp_map}"
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json()["event"] == "subscribed"
        for operation, expected in [(weather, {"weather": "dest"}), (daytime, {"weather": "dest", "daytime": "night"})]:
            scene = editor.post(url, json=operation).json()
            assert scene["environment"] == expected
            assert socket.receive_json() == {"channel": channel, "event": "tokens", "data": scene}
    assert player.get(url).json() == scene
    assert editor.post(url, json={**weather, "weather": ""}).json()["environment"] == {"weather": "", "daytime": "night"}
    assert editor.post(url, json={"op": "reset"}).json()["environment"] == {"weather": "", "daytime": "night"}
    assert editor.post(url, json={**weather, "weather": None}).json()["environment"] == {"daytime": "night"}
    assert "environment" not in editor.post(url, json={**daytime, "daytime": None}).json()


def test_basic_grid_and_ruler_are_dm_only_and_shared(editor, player, tmp_map):
    url = f"/api/map/bojove/{tmp_map}/zakladni"
    grid = {"op": "set-grid", "grid": True}
    ruler = {"op": "set-ruler", "ruler": {"from": {"x": 0, "y": 0}, "to": {"x": 2, "y": 1}}}
    assert player.post(url, json=grid).status_code == 403
    assert player.post(url, json=ruler).status_code == 403
    assert editor.post(url, json={"op": "set-ruler", "ruler": {"from": {"x": -1, "y": 0}, "to": {"x": 2, "y": 1}}}).status_code == 422
    assert editor.post(url, json=grid).json()["environment"] == {"grid": True}
    assert editor.post(url, json=ruler).json()["environment"] == {"grid": True, "ruler": {"from": {"x": 0, "y": 0}, "to": {"x": 2, "y": 1}}}
    assert player.get(url).json()["environment"]["ruler"]["to"] == {"x": 2, "y": 1}
    assert editor.post(url, json={"op": "set-ruler", "ruler": None}).json()["environment"] == {"grid": True}
    assert "environment" not in editor.post(url, json={"op": "set-grid", "grid": False}).json()


def test_basic_locked_door_requires_explicit_dm_unlock(editor, player, tmp_map):
    url = f"/api/map/bojove/{tmp_map}"
    door = {"id": "lock", "typ": "door", "a": [1, 0], "b": [1, 1], "locked": True}
    assert editor.put(url, json={"steny": [door]}).status_code == 200
    scene = f"{url}/zakladni"
    toggle = {"op": "toggle-door", "id": "lock"}
    unlock = {"op": "unlock-door", "id": "lock"}
    assert player.post(scene, json=toggle).status_code == 403
    assert player.post(scene, json=unlock).status_code == 403
    assert editor.post(scene, json=toggle).status_code == 409
    assert player.get(scene).json() == {"tokens": [], "version": 0}
    assert editor.post(scene, json=unlock).json()["fixtures"] == {"doors": {"lock": True}}
    assert player.get(scene).json()["fixtures"] == {"doors": {"lock": True}}
    assert player.post(scene, json=toggle).json()["fixtures"] == {"doors": {"lock": False}}
    assert player.post(scene, json=toggle).status_code == 403


def test_basic_doors_and_lights_sync_without_exposing_private_fixtures(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}"
    scene = f"{url}/zakladni"
    door = {"id": "door", "typ": "door", "a": [1, 0], "b": [1, 1]}
    light = {"id": "torch", "x": 2, "y": 1, "bright": 10, "dim": 5, "zap": False}
    assert editor.put(url, json={"steny": [door, {**door, "id": "hidden", "typ": "secret"}],
                                 "svetla": [light, {**light, "id": "dm", "dmOnly": True}]}).status_code == 200
    assert player.post(scene, json={"op": "toggle-door", "id": "hidden"}).status_code == 404
    assert player.post(scene, json={"op": "toggle-source", "id": "dm"}).status_code == 404
    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    channel = f"basic-map:{tmp_map}"
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json()["event"] == "subscribed"
        opened = editor.post(scene, json={"op": "toggle-door", "id": "door"}).json()
        assert opened["fixtures"] == {"doors": {"door": True}}
        assert socket.receive_json() == {"channel": channel, "event": "tokens", "data": opened}
        lit = player.post(scene, json={"op": "toggle-source", "id": "torch"}).json()
        assert lit["fixtures"] == {"doors": {"door": True}, "sources": {"torch": True}}
        assert socket.receive_json() == {"channel": channel, "event": "tokens", "data": lit}
        assert player.get(scene).json() == lit

    assert editor.put(url, json={"svetla": [{**light, "dmOnly": True}]}).status_code == 200
    assert player.get(scene).json()["fixtures"] == {"doors": {"door": True}}
    assert player.get(f"{scene}/mapa").json()["steny"][0] == door


def test_crop_and_undo_do_not_write_token_positions(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}"
    scene = f"{url}/zakladni"
    channel = f"basic-map:{tmp_map}"
    saved = player.post(scene, json={"op": "add", "name": "Okraj", "x": 3, "y": 2}).json()
    token, = saved["tokens"]
    assert token["terrain"] == [3, 2]
    original_grid = player.get(f"{scene}/mapa").json()["mrizka"]
    shrunk = {"mrizka": [".."], "posunMrizky": [-2, -1]}

    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json()["event"] == "subscribed"
        assert editor.put(url, json=shrunk).status_code == 200
        assert socket.receive_json() == {"channel": channel, "event": "grid", "data": {}}
        assert player.get(f"{scene}/mapa").json()["mrizka"] == [".."]
        assert player.get(scene).json() == saved
        assert editor.put(url, json={"mrizka": original_grid, "posunMrizky": [0, 0]}).status_code == 200
        assert socket.receive_json() == {"channel": channel, "event": "grid", "data": {}}
        assert player.get(scene).json() == saved

    assert editor.put(url, json=shrunk).status_code == 200
    moved = player.post(scene, json={"op": "move", "id": token["id"], "x": 0, "y": 0}).json()
    assert moved["tokens"][0]["terrain"] == [2, 1]
    assert player.post(scene, json={"op": "remove", "id": token["id"]}).json()["tokens"] == []


@pytest.mark.parametrize("coords", [{"x": 0, "y": 1}, {"terrain": [-1, 2], "image": [.875, .5]}])
def test_legacy_basic_tokens_migrate_once_using_saved_map_frame(editor, player, tmp_map, coords):
    url = f"/api/map/bojove/{tmp_map}"
    assert editor.put(url, json={"posunMrizky": [1, -1], "obrazek": "bojove/mapa.jpg"}).status_code == 200
    token = {"id": "0" * 32, "name": "Stráž", "color": "#356e8d"}
    con = db.connect()
    with con:
        con.execute("INSERT INTO basic_map_scenes(map_id,tokens,version) VALUES(?,?,7)",
                    (tmp_map, db.jdump([{**token, **coords}])))
    db.init_schema()
    expected = {"tokens": [{**token, "terrain": [-1, 2]}], "version": 7}
    assert player.get(f"{url}/zakladni").json() == expected
    assert editor.put(url, json={"posunMrizky": [-2, 2]}).status_code == 200
    db.init_schema()
    assert player.get(f"{url}/zakladni").json() == expected


def test_first_background_after_grid_shift_refreshes_basic_map_not_tokens(editor, player, tmp_map, monkeypatch):
    url = f"/api/map/bojove/{tmp_map}"
    scene = f"{url}/zakladni"
    saved = player.post(scene, json={"op": "add", "name": "Stráž", "x": 1, "y": 1}).json()
    assert editor.put(url, json={"posunMrizky": [1, 0], "mrizka": ["....", "..##", "...."]}).status_code == 200
    assert "obrazek" not in player.get(f"{scene}/mapa").json()
    channel = f"basic-map:{tmp_map}"
    monkeypatch.setattr(security, "get_user", lambda _token: {"role": "player"})
    with player.websocket_connect("/api/ws") as socket:
        socket.send_json({"op": "sub", "channel": channel})
        assert socket.receive_json()["event"] == "subscribed"
        uploaded = editor.post(f"{url}/obrazek", files={"file": ("map.png", b"\x89PNG", "image/png")})
        assert uploaded.status_code == 200
        assert socket.receive_json() == {"channel": channel, "event": "grid", "data": {}}
        assert player.get(f"{scene}/mapa").json()["obrazek"] == uploaded.json()["obrazek"]
        assert player.get(scene).json() == saved


def test_clear_background_is_idempotent(editor, player, tmp_map):
    url = f"/api/map/bojove/{tmp_map}"
    assert editor.put(url, json={"obrazek": "bojove/mapa.jpg"}).status_code == 200
    for _ in range(2):
        response = editor.put(url, json={"obrazek": None})
        assert response.status_code == 200
        assert "obrazek" not in response.json()["mapa"]
        assert "obrazek" not in player.get(f"{url}/zakladni/mapa").json()


def test_stale_terrain_save_keeps_background_uploaded_by_another_tab(editor, tmp_map):
    url = f"/api/map/bojove/{tmp_map}"
    stale = editor.get(f"{url}/zakladni/mapa").json()
    assert "obrazek" not in stale
    other_tab = TestClient(app)
    uploaded = other_tab.post(f"{url}/obrazek", files={"file": ("map.png", b"\x89PNG", "image/png")})
    assert uploaded.status_code == 200
    save = editor.put(url, json={"mrizka": ["#.."]})
    assert save.status_code == 200
    assert save.json()["mapa"]["mrizka"] == ["#.."]
    assert editor.get(f"{url}/zakladni/mapa").json()["obrazek"] == uploaded.json()["obrazek"]


def test_player_filter(editor, player, tmp_map):
    mid = tmp_map
    editor.put(f"/api/map/bojove/{mid}", json={
        "steny": [{"id": "w1", "a": [1, 0], "b": [1, 1], "typ": "secret"}],
        "poznamky": [{"id": "n1", "x": 0, "y": 0, "text": "tajné"}],
        "objekty": [{"id": "o1", "asset": "s", "x": 1, "y": 1, "w": 1, "h": 1, "dmOnly": True},
                    {"id": "o2", "asset": "s", "x": 2, "y": 1, "w": 1, "h": 1}],
        "kresby": [{"id": "k1", "kind": "line", "pts": [[0, 0], [1, 1]], "stroke": "#fff",
                    "width": 1, "dmOnly": True}],
    })
    r = player.get("/api/map/data")
    m = next(x["data"] for x in r.json()["bojove_mapy"] if x["id"] == mid)
    assert "poznamky" not in m
    assert m["steny"][0]["typ"] == "wall"          # secret → wall
    assert [o["id"] for o in m["objekty"]] == ["o2"]
    assert m.get("kresby", []) == []


def test_atlas_correction_log_is_editor_only(editor, player, tmp_path, monkeypatch):
    monkeypatch.setattr(map_api, "MAPY", tmp_path)
    entry = {"vrstva": "symboly", "typ": "pristav", "nazev": "Přístaviště", "puvodni": [1, 2],
             "nova": [2, 2], "vzdalenost": 1, "duvod": "Kotva ve vodě"}
    (tmp_path / "presuny_atlasu.json").write_text(json.dumps([entry]), encoding="utf-8")
    assert editor.get("/api/map/data").json()["presuny"] == [entry]
    assert player.get("/api/map/data").json()["presuny"] == []


def test_atlas_data_supports_gzip_without_changing_geometry(editor, tmp_path, monkeypatch):
    monkeypatch.setattr(map_api, "MAPY", tmp_path)
    (tmp_path / "mista.json").write_text(json.dumps({"_popis": "Popis míst na mapě. " * 100}), encoding="utf-8")
    identity = editor.get("/api/map/data", headers={"Accept-Encoding": "identity"})
    compressed = editor.get("/api/map/data", headers={"Accept-Encoding": "gzip"})
    assert identity.status_code == compressed.status_code == 200
    assert "content-encoding" not in identity.headers
    assert compressed.headers["content-encoding"] == "gzip"
    assert "Accept-Encoding" in compressed.headers["vary"]
    assert int(compressed.headers["content-length"]) < len(identity.content)
    assert compressed.content == identity.content


@pytest.mark.parametrize(("accept_encoding", "expected"), [
    ("gzip;q=0, identity", None),
    ("*;q=0.5, gzip;q=0", None),
    ("gzip;q=0, *;q=1", None),
    ("*;q=0", None),
    ("x-gzip, br", None),
    ("gzip;q=1.01, *;q=1", None),
    ("*;q=0.5, br", "gzip"),
    ("*;q=0, GZip; Q=0.001", "gzip"),
])
def test_atlas_data_respects_encoding_weights(editor, tmp_path, monkeypatch, accept_encoding, expected):
    monkeypatch.setattr(map_api, "MAPY", tmp_path)
    (tmp_path / "mista.json").write_text(json.dumps({"_popis": "Popis míst na mapě. " * 100}), encoding="utf-8")
    response = editor.get("/api/map/data", headers={"Accept-Encoding": accept_encoding})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == expected
    assert "Accept-Encoding" in response.headers["vary"]


def test_saved_border_and_territory_contour_are_served_on_atlas_reload(editor, player, tmp_path, monkeypatch):
    maps = tmp_path / "11_Mapy"
    maps.mkdir()
    monkeypatch.setattr(map_api, "MAPY", maps)
    monkeypatch.setattr(importer, "ROOT", tmp_path)
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "atlas.db")
    monkeypatch.setattr(db, "_local", threading.local())
    db.init_schema()
    old = {"body": [[0, 0], [20, 0]]}
    new = {"body": [[0, 0], [10, 8], [20, 0]]}
    initial = {"hranice": [old], "zeme": [{"nazev": "Mönohen", "body": [[*old["body"], [20, 20], [0, 20]]]}]}
    edited = {"hranice": [new], "zeme": [{"nazev": "Mönohen", "body": [[*new["body"], [20, 20], [0, 20]]]}]}
    (maps / "svet.json").write_text(json.dumps(initial), encoding="utf-8")
    importer.Importer().ingest_map_geometry()
    db.connect().commit()
    assert player.get("/api/map/data").json()["svet"] == initial

    response = editor.put("/api/map/soubor", json={"soubor": "svet.json", "obsah": json.dumps(edited)})
    assert response.status_code == 200, response.text
    assert json.loads((maps / "svet.json").read_text(encoding="utf-8")) == edited
    assert player.get("/api/map/data").json()["svet"] == edited


def test_moving_a_place_keeps_its_atlas_art_identity(editor, tmp_path, monkeypatch):
    monkeypatch.setattr(map_api, "MAPY", tmp_path)
    original = {"nazev": "Město", "typ": "mesto", "x": 200, "y": 150}
    response = editor.post("/api/map/places", json=original)
    assert response.status_code == 200, response.text
    pid = next(p["id"] for p in editor.get("/api/map/data").json()["mista"] if p["nazev"] == original["nazev"])
    try:
        for x in (240, 270):
            response = editor.put(f"/api/map/places/{pid}", json={**original, "x": x})
            assert response.status_code == 200, response.text
            data = editor.get("/api/map/data").json()
            for places in (data["mista"], data["mista_raw"]):
                place = next(p for p in places if p["nazev"] == original["nazev"])
                assert place["x"] == x
                assert place["ilustraceId"] == '["Město",200,150]'
    finally:
        editor.delete(f"/api/map/places/{pid}")


def test_image_validation(editor, tmp_map):
    mid = tmp_map
    r = editor.post(f"/api/map/bojove/{mid}/obrazek",
                    files={"file": ("x.txt", BytesIO(b"hello"), "text/plain")})
    assert r.status_code == 400
    png = bytes.fromhex("89504e470d0a1a0a") + b"\x00" * 32
    r = editor.post(f"/api/map/bojove/{mid}/obrazek",
                    files={"file": ("mapa.png", BytesIO(png), "image/png")})
    assert r.status_code == 200, r.text
    assert r.json()["obrazek"].endswith(".png")


def test_byte_identical_roundtrip(editor):
    raw_before = JSON_F.read_bytes()
    r = editor.post("/api/map/bojove", json={"nazev": "RoundTrip Tmp"})
    mid = r.json()["id"]
    # soubor po přidání: původní položky nesmí být přeformátované — porovnej
    # serializaci původních map před/po
    before = json.loads(raw_before)
    after = json.loads(JSON_F.read_text(encoding="utf-8"))
    for mb, ma in zip(before["mapy"], after["mapy"]):
        assert json.dumps(mb, ensure_ascii=False, indent=1) == \
               json.dumps(ma, ensure_ascii=False, indent=1)
    editor.delete(f"/api/map/bojove/{mid}")
    assert JSON_F.read_bytes() == raw_before


def test_paint_atmosphere_roundtrip(editor, monkeypatch, tmp_path):
    from app.api import battle_maps

    storage = tmp_path / "mapy.json"
    monkeypatch.setattr(battle_maps, "JSON_F", storage)
    fields = {
        "malba": [{"id": "s", "t": "hlina", "b": 1.25, "o": .8, "h": .4,
                   "p": [[.1, .2], [1.75, 2.3]]}],
        "atmosfera": {"amb": .15, "barva": "#101522", "vineta": .6},
        "pocasi": {"typ": "bourka", "sila": .8, "vitr": 125},
        "interiery": [{"id": "roof", "poly": [[.5,.5],[3,.5],[3,2],[.5,2]]}],
        "objekty": [{"id": "portal", "asset": "portal", "anim": False, "x": 1, "y": 1, "w": 2, "h": 2, "opacity": .3}],
        "svetla": [{"id": "l", "x": 1.2, "y": 2.3, "bright": 10, "dim": 15,
                    "intenzita": .7, "blikani": True}],
    }
    r = editor.post("/api/map/bojove", json={"nazev": "Visual Roundtrip Tmp", **fields})
    assert r.status_code == 200, r.text
    mid = r.json()["id"]
    try:
        stored = json.loads(storage.read_text())["mapy"][0]
        for key, value in fields.items():
            assert stored[key] == value
            assert r.json()["mapa"][key] == value
        r = editor.put(f"/api/map/bojove/{mid}", json={"malba": [], "atmosfera": None, "interiery": []})
        assert r.status_code == 200, r.text
        stored = json.loads(storage.read_text())["mapy"][0]
        assert stored["malba"] == []
        assert stored["interiery"] == []
        assert "atmosfera" not in stored
        assert stored["svetla"] == fields["svetla"]
    finally:
        editor.delete(f"/api/map/bojove/{mid}")


def test_routes_roundtrip(editor, monkeypatch, tmp_path):
    from app.api import battle_maps

    storage = tmp_path / "routes.json"
    monkeypatch.setattr(battle_maps, "JSON_F", storage)
    routes = [{"id": k, "druh": k, "pts": [[.2, .3], [3.4, 4.5]],
               "sirka": .75, "hladke": True, "seed": 42}
              for k in ("cesta", "molo", "plot", "zidka")]
    r = editor.post("/api/map/bojove", json={"nazev": "Route Roundtrip Tmp", "trasy": routes})
    assert r.status_code == 200, r.text
    mid = r.json()["id"]
    try:
        assert r.json()["mapa"]["trasy"] == routes
        assert json.loads(storage.read_text())["mapy"][0]["trasy"] == routes
        assert battle_maps.strip_for_player(r.json()["mapa"])["trasy"] == routes
        updated = [{**routes[0], "pts": [[1.25, 2.5], [4, 5], [7, 6]]}]
        r = editor.put(f"/api/map/bojove/{mid}", json={"trasy": updated})
        assert r.status_code == 200, r.text
        assert json.loads(storage.read_text())["mapy"][0]["trasy"] == updated
        assert editor.put(f"/api/map/bojove/{mid}", json={"trasy": []}).json()["mapa"]["trasy"] == []
    finally:
        editor.delete(f"/api/map/bojove/{mid}")
