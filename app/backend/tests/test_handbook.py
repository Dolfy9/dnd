from fastapi.testclient import TestClient

from app.main import app


def test_handbook_separates_player_chapters_from_dm_tools():
    with TestClient(app) as client:
        response = client.get("/api/rules/handbook/chapters")
        assert response.status_code == 200
        payload = response.json()
        chapters = payload["chapters"]
        assert set(chapters) == {"pravidla_hry", "tvorba_postavy"}
        assert '<h2 id="d20-tests">' in chapters["pravidla_hry"]
        assert '<h2 id="multiclassing">' in chapters["tvorba_postavy"]
        assert "<table>" in chapters["tvorba_postavy"]
        assert payload["translations"]


def test_handbook_includes_creature_translations():
    with TestClient(app) as client:
        payload = client.get("/api/rules/handbook/chapters").json()
        flyby = "The owl doesn't provoke Opportunity Attacks when it flies out of an enemy's reach."
        assert payload["translations"][flyby] == "Sova nevyvolává Opportunity Attacks, když odlétá z dosahu nepřítele."
