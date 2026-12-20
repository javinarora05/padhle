from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.services.revision_scheduler import RevisionSchedulerService
from app.tests.conftest import auth_headers


def test_sm2_deterministic_scheduler():
    # First 2 successful recalls: 1d -> 6d
    rep1, iv1, ef1 = RevisionSchedulerService.compute_next_sm2(0, 1, 2.5, 4)
    assert (rep1, iv1) == (1, 1)
    rep2, iv2, ef2 = RevisionSchedulerService.compute_next_sm2(rep1, iv1, ef1, 4)
    assert (rep2, iv2) == (2, 6)
    rep3, iv3, _ = RevisionSchedulerService.compute_next_sm2(rep2, iv2, ef2, 5)
    assert rep3 == 3
    assert iv3 >= 14

    # Recall failure resets repetition count & interval to 1 day
    rep_fail, iv_fail, ef_fail = RevisionSchedulerService.compute_next_sm2(3, 15, 2.5, 1)
    assert (rep_fail, iv_fail) == (0, 1)
    assert ef_fail < 2.5


def test_mastery_gap_detection_and_revision_flow(client: TestClient):
    headers = auth_headers(client, "mastery@example.com")

    # Generate & submit poor answers to trigger weak/misunderstood mastery + auto-scheduled revision
    gen = client.post(
        "/api/practice/generate",
        headers=headers,
        json={
            "topic_name": "Dynamic Programming",
            "difficulty": "hard",
            "question_type": "true_false",
            "num_questions": 2,
        },
    )
    sess = gen.json()
    wrong_answers = [{"question_id": q["id"], "answer": "False"} for q in sess["questions"]]
    sub = client.post(
        f"/api/practice/sessions/{sess['id']}/submit",
        headers=headers,
        json={"answers": wrong_answers, "duration_minutes": 10},
    )
    assert sub.status_code == 200

    masteries = client.get("/api/progress/mastery", headers=headers).json()
    assert len(masteries) == 1
    dp = masteries[0]
    assert dp["topic_name"] == "Dynamic Programming"
    assert dp["consecutive_mistakes"] == 2
    assert dp["status"] in ("misunderstood", "weak")
    assert "Mastery" in dp["explanation"]

    # Auto-scheduled revision item exists
    revs = client.get("/api/revision", headers=headers).json()
    assert len(revs) == 1
    rev_id = revs[0]["id"]
    assert revs[0]["bucket"] in ("today", "overdue")

    # Complete a recall review (quality=4)
    reviewed = client.post(
        f"/api/revision/{rev_id}/review",
        headers=headers,
        json={"recall_quality": 4, "duration_minutes": 12},
    )
    assert reviewed.status_code == 200
    assert reviewed.json()["repetition_count"] == 1
    assert reviewed.json()["bucket"] == "completed"
    # Next review is strictly in the future
    next_dt = datetime.fromisoformat(reviewed.json()["next_review_at"].replace("Z", "+00:00"))
    assert next_dt > datetime.now(UTC) + timedelta(hours=12)
