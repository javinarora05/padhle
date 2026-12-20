from fastapi.testclient import TestClient

from app.tests.conftest import auth_headers


def test_syllabus_generation_and_hierarchy_editing(client: TestClient):
    headers = auth_headers(client, "syllabus@example.com")

    # Requires at least one processed document
    empty_gen = client.post("/api/syllabus/generate", headers=headers, json={})
    assert empty_gen.status_code == 400

    # Upload structured notes
    client.post(
        "/api/documents/notes",
        headers=headers,
        json={
            "title": "Data Structures Handbook",
            "content": (
                "Chapter 1: Arrays and Linked Lists\n\n"
                "Arrays store elements contiguously in memory allowing O(1) random access.\n\n"
                "Chapter 2: Trees and Graphs\n\n"
                "Binary trees and adjacency lists model hierarchical and networked relationships."
            ),
            "source_type": "notes",
        },
    )

    gen = client.post("/api/syllabus/generate", headers=headers, json={"replace_existing": True})
    assert gen.status_code == 200, gen.text
    payload = gen.json()
    assert payload["generated_count"] >= 2
    tree = payload["tree"]
    assert len(tree) >= 1
    root_id = tree[0]["id"]

    # Add manual child topic
    child = client.post(
        "/api/syllabus/nodes",
        headers=headers,
        json={
            "parent_id": root_id,
            "title": "Red-Black Trees",
            "node_type": "topic",
            "estimated_minutes": 45,
        },
    )
    assert child.status_code == 201
    child_id = child.json()["id"]

    # Edit & mark completed
    patched = client.patch(
        f"/api/syllabus/nodes/{child_id}",
        headers=headers,
        json={"title": "Balanced Red-Black Trees", "is_completed": True},
    )
    assert patched.status_code == 200
    assert patched.json()["is_completed"] is True
    assert patched.json()["title"] == "Balanced Red-Black Trees"

    # Delete child node
    assert client.delete(f"/api/syllabus/nodes/{child_id}", headers=headers).status_code == 204
