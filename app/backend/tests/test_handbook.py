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
