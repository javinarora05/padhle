from fastapi.testclient import TestClient

from app.tests.conftest import auth_headers


def test_dashboard_analytics_resources_and_settings(client: TestClient):
    headers = auth_headers(client, "analytics@example.com")

    # Upload note + log study session
    client.post(
        "/api/documents/notes",
        headers=headers,
        json={
            "title": "Computer Networks",
            "content": "TCP uses a three-way handshake (SYN, SYN-ACK, ACK) for reliable connections.",
            "source_type": "notes",
        },
    )
    study = client.post(
        "/api/progress/study-sessions",
        headers=headers,
        json={"activity_type": "study", "topic_name": "TCP Handshake", "duration_minutes": 25},
    )
    assert study.status_code == 201

    dash = client.get("/api/dashboard", headers=headers)
    assert dash.status_code == 200
    d_json = dash.json()
    assert d_json["total_study_minutes"] >= 25
    assert d_json["documents_count"] == 1
    assert d_json["current_streak_days"] >= 1
    assert len(d_json["weekly_activity"]) == 7

    analytics = client.get("/api/progress/analytics", headers=headers)
    assert analytics.status_code == 200
    assert analytics.json()["total_study_minutes"] >= 25

    pack = client.get("/api/resources/study-pack", headers=headers)
    assert pack.status_code == 200
    assert len(pack.json()["flashcards"]) >= 1

    md = client.get("/api/resources/export-markdown", headers=headers)
    assert md.status_code == 200
    assert "# Padhle-Beta Personal Study Pack" in md.text

    # AI health & preferences
    health = client.get("/api/settings/ai-health", headers=headers)
    assert health.status_code == 200
    assert health.json()["embedding_device"] == "cpu"

    prefs = client.patch(
        "/api/settings/preferences",
        headers=headers,
        json={"study_goal_minutes_per_day": 90, "preferred_model": "qwen2.5:7b"},
    )
    assert prefs.status_code == 200
    assert prefs.json()["study_goal_minutes_per_day"] == 90
    assert prefs.json()["preferred_model"] == "qwen2.5:7b"
