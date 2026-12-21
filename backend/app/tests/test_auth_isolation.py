from fastapi.testclient import TestClient

from app.tests.conftest import auth_headers


def test_registration_login_and_auth_guards(client: TestClient):
    # Unauthenticated access rejected
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/documents").status_code == 401

    reg = client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "full_name": "Alice", "password": "Password123!"},
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["access_token"]
    assert data["user"]["email"] == "alice@example.com"

    # Duplicate email returns 409
    dup = client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "full_name": "Alice", "password": "Password123!"},
    )
    assert dup.status_code == 409

    # Wrong password rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    # Valid login works
    good_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "Password123!"},
    )
    assert good_login.status_code == 200
    token = good_login.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["full_name"] == "Alice"


def test_strict_per_user_data_isolation(client: TestClient):
    headers_a = auth_headers(client, "usera@example.com", "User A")
    headers_b = auth_headers(client, "userb@example.com", "User B")

    # User A creates a document, syllabus node, tutor session, practice session, and revision
    doc = client.post(
        "/api/documents/notes",
        headers=headers_a,
        json={
            "title": "Secret Quantum Notes",
            "content": "Quantum entanglement connects correlated particle states across distance.",
            "source_type": "notes",
        },
    )
    assert doc.status_code == 202
    doc_id = doc.json()["id"]

    node = client.post(
        "/api/syllabus/nodes",
        headers=headers_a,
        json={"title": "Quantum Mechanics", "node_type": "subject"},
    )
    assert node.status_code == 201
    node_id = node.json()["id"]

    tutor_sess = client.post(
        "/api/tutor/sessions",
        headers=headers_a,
        json={"title": "Private Tutor"},
    )
    sess_id = tutor_sess.json()["id"]

    rev = client.post(
        "/api/revision/schedule",
        headers=headers_a,
        json={"topic_name": "Quantum Entanglement"},
    )
    rev_id = rev.json()["id"]

    # User B sees empty lists and gets 404 on every User A resource
    assert client.get("/api/documents", headers=headers_b).json() == []
    assert client.get(f"/api/documents/{doc_id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/documents/{doc_id}", headers=headers_b).status_code == 404
    assert (
        client.patch(
            f"/api/syllabus/nodes/{node_id}", headers=headers_b, json={"title": "Hacked"}
        ).status_code
        == 404
    )
    assert client.get(f"/api/tutor/sessions/{sess_id}", headers=headers_b).status_code == 404
    assert (
        client.post(
            f"/api/revision/{rev_id}/review",
            headers=headers_b,
            json={"recall_quality": 5, "duration_minutes": 5},
        ).status_code
        == 404
    )
