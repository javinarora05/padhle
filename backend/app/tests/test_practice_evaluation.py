from fastapi.testclient import TestClient

from app.tests.conftest import auth_headers


def test_practice_hides_answers_before_submit_and_anti_fluff_grading(client: TestClient):
    headers = auth_headers(client, "practice@example.com")

    client.post(
        "/api/documents/notes",
        headers=headers,
        json={
            "title": "OS Memory Management",
            "content": (
                "Virtual memory maps virtual addresses to physical frames using page tables and a TLB cache. "
                "Page faults occur when a referenced page is not currently resident in RAM."
            ),
            "source_type": "notes",
        },
    )

    gen = client.post(
        "/api/practice/generate",
        headers=headers,
        json={
            "topic_name": "Virtual Memory",
            "difficulty": "medium",
            "question_type": "mixed",
            "num_questions": 4,
        },
    )
    assert gen.status_code == 201, gen.text
    session = gen.json()
    assert session["status"] == "in_progress"
    assert len(session["questions"]) == 4

    # Answers MUST NOT be revealed before submission
    for q in session["questions"]:
        assert "expected_answer" not in q
        assert "explanation" not in q

    # Also verify GET before submission hides answers
    get_before = client.get(f"/api/practice/sessions/{session['id']}", headers=headers).json()
    for q in get_before["questions"]:
        assert "expected_answer" not in q

    # Submit answers: make subjective answers verbose off-topic filler to test anti-fluff
    answers = []
    for q in session["questions"]:
        if q["question_type"] == "true_false":
            answers.append({"question_id": q["id"], "answer": "True"})
        elif q["question_type"] == "mcq":
            answers.append({"question_id": q["id"], "answer": q["options_json"][0]})
        else:
            fluff = " ".join(["completely unrelated verbose filler text"] * 35)
            answers.append({"question_id": q["id"], "answer": fluff})

    sub = client.post(
        f"/api/practice/sessions/{session['id']}/submit",
        headers=headers,
        json={"answers": answers, "duration_minutes": 12},
    )
    assert sub.status_code == 200, sub.text
    evaluated = sub.json()
    assert evaluated["status"] == "submitted"
    for q in evaluated["questions"]:
        assert "expected_answer" in q
        assert "explanation" in q
        assert q["evaluation_json"] is not None
        if q["question_type"] not in ("true_false", "mcq"):
            # Verbose filler must receive a low score (< 50% of marks)
            assert q["earned_marks"] < q["marks"] * 0.5
