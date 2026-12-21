"""Streaming tutor endpoint (SSE): deltas, citation mapping, insufficient marker, failures."""

import json
from collections.abc import AsyncIterator

from fastapi.testclient import TestClient

from app.services.llm_provider import LLMUnavailableError, set_llm_provider
from app.tests.conftest import OfflineMockProvider, auth_headers, upload_and_wait


class ScriptedStreamProvider(OfflineMockProvider):
    """Streams a fixed script of deltas; optionally fails part-way through."""

    def __init__(self, pieces: list[str], fail_after: int | None = None):
        self.pieces = pieces
        self.fail_after = fail_after
        self.prompts: list[list[dict[str, str]]] = []

    async def chat_stream(self, messages, model=None, temperature=0.2):
        self.prompts.append(messages)

        async def gen() -> AsyncIterator[str]:
            for i, piece in enumerate(self.pieces):
                if self.fail_after is not None and i >= self.fail_after:
                    raise LLMUnavailableError("model crashed")
                yield piece

        return "mock-model", gen()


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    events = []
    for block in raw.strip().split("\n\n"):
        name, data = None, None
        for line in block.splitlines():
            if line.startswith("event: "):
                name = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
        if name:
            events.append((name, data))
    return events


def _setup(client: TestClient, email: str) -> tuple[dict[str, str], str]:
    headers = auth_headers(client, email)
    upload_and_wait(
        client,
        headers,
        endpoint="/api/documents/notes",
        json={
            "title": "Networks",
            "content": "TCP uses a three-way handshake of SYN, SYN-ACK and ACK to establish "
            "reliable connections between hosts.",
            "source_type": "notes",
        },
    )
    sess = client.post("/api/tutor/sessions", headers=headers, json={"title": "Net"}).json()
    return headers, sess["id"]


def _ask(client, headers, sid, question="How does the TCP handshake work?"):
    res = client.post(
        f"/api/tutor/sessions/{sid}/ask/stream", headers=headers, json={"question": question}
    )
    assert res.status_code == 200, res.text
    assert res.headers["content-type"].startswith("text/event-stream")
    return _parse_sse(res.text)


def test_stream_emits_deltas_and_final_message_with_verified_citations(client: TestClient):
    headers, sid = _setup(client, "stream1@example.com")
    set_llm_provider(
        ScriptedStreamProvider(["TCP opens with ", "SYN, then SYN-ACK [S", "1], then ACK [S9]."])
    )
    events = _ask(client, headers, sid)
    kinds = [k for k, _ in events]
    assert kinds[0] == "user_message"
    assert kinds[-1] == "assistant_message"
    assert "delta" in kinds

    streamed = "".join(d["text"] for k, d in events if k == "delta")
    assert "SYN-ACK" in streamed
    final = events[-1][1]
    assert final["grounding_status"] == "source_grounded"
    assert final["model_used"] == "mock-model"
    # [S1] renumbered to [1]; invented [S9] dropped; citation points at the real chunk.
    assert "[1]" in final["content"] and "[S" not in final["content"]
    assert len(final["citations_json"]) == 1

    # Persisted in session history.
    detail = client.get(f"/api/tutor/sessions/{sid}", headers=headers).json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert detail["messages"][1]["content"] == final["content"]


def test_insufficient_marker_is_hidden_and_flags_answer(client: TestClient):
    headers, sid = _setup(client, "stream2@example.com")
    set_llm_provider(
        ScriptedStreamProvider(["INSUFF", "ICIENT_MATERIAL: The notes ", "don't cover UDP."])
    )
    events = _ask(client, headers, sid, "How does the TCP handshake compare to UDP?")
    streamed = "".join(d["text"] for k, d in events if k == "delta")
    assert "INSUFFICIENT" not in streamed
    assert "don't cover UDP" in streamed
    final = events[-1][1]
    assert final["grounding_status"] == "insufficient_material"
    assert final["citations_json"] == []


def test_offline_model_streams_retrieval_fallback(client: TestClient):
    headers, sid = _setup(client, "stream3@example.com")  # default provider is offline
    events = _ask(client, headers, sid)
    final = events[-1][1]
    assert final["model_used"] == "local-retrieval-only"
    assert final["citations_json"]


def test_mid_stream_failure_saves_partial_answer(client: TestClient):
    headers, sid = _setup(client, "stream4@example.com")
    set_llm_provider(ScriptedStreamProvider(["TCP uses ", "a handshake [S1]", " and more"], 2))
    events = _ask(client, headers, sid)
    final = events[-1][1]
    assert final["grounding_status"] == "partial_grounding"
    assert "cut off" in final["content"]
    assert "a handshake" in final["content"]


def test_no_material_short_circuits_without_model(client: TestClient):
    headers = auth_headers(client, "stream5@example.com")
    sid = client.post("/api/tutor/sessions", headers=headers, json={"title": "x"}).json()["id"]
    provider = ScriptedStreamProvider(["should not be called"])
    set_llm_provider(provider)
    events = _ask(client, headers, sid, "Explain photosynthesis")
    assert events[-1][1]["grounding_status"] == "insufficient_material"
    assert provider.prompts == []


def test_stream_rejects_foreign_session(client: TestClient):
    owner_headers, sid = _setup(client, "stream6@example.com")
    other = auth_headers(client, "stream7@example.com")
    res = client.post(
        f"/api/tutor/sessions/{sid}/ask/stream", headers=other, json={"question": "hi there"}
    )
    assert res.status_code == 404
