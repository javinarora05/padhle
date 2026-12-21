"""Regression tests for the production-hardening fixes (security, ingestion, retrieval, ops)."""

import asyncio
import socket

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.rate_limit import RateLimitMiddleware, client_ip
from app.models.document import Document
from app.services import document_processor
from app.services.rag_service import query_terms
from app.tests.conftest import auth_headers, upload_and_wait
from app.workers.ingestion_worker import INTERRUPTED_MESSAGE, recover_interrupted_jobs

# --------------------------------------------------------------------------- config


def test_weak_secret_rejected_outside_development():
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY="change-this-in-production-min-32-chars")
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY="short")
    ok = Settings(ENVIRONMENT="production", SECRET_KEY="x7Kq" * 12)
    assert not ok.is_development


# --------------------------------------------------------------------------- rate limiting


def _limited_app(general: int, auth: int, proxies: set[str]) -> TestClient:
    app = FastAPI()
    app.add_middleware(
        RateLimitMiddleware,
        requests_per_minute=general,
        auth_requests_per_minute=auth,
        trusted_proxies=proxies,
    )

    @app.post("/api/auth/login")
    def login():
        return {"ok": True}

    @app.get("/api/x")
    def x():
        return {"ok": True}

    return TestClient(app)


def test_auth_endpoints_have_stricter_limit():
    c = _limited_app(general=100, auth=3, proxies=set())
    codes = [c.post("/api/auth/login").status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    blocked = c.post("/api/auth/login")
    assert blocked.headers.get("Retry-After")
    # Normal endpoints are unaffected by the auth bucket.
    assert c.get("/api/x").status_code == 200


def test_forwarded_for_only_trusted_from_configured_proxy():
    # "testclient" is the peer host TestClient reports.
    behind_proxy = _limited_app(general=2, auth=100, proxies={"testclient"})
    for ip in ("1.1.1.1", "2.2.2.2", "3.3.3.3"):
        # Distinct real clients behind the proxy get distinct buckets.
        for _ in range(2):
            r = behind_proxy.get("/api/x", headers={"X-Forwarded-For": ip})
            assert r.status_code == 200
    assert behind_proxy.get("/api/x", headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 429

    # Without a trusted proxy, spoofed headers don't buy extra quota.
    direct = _limited_app(general=2, auth=100, proxies=set())
    codes = [
        direct.get("/api/x", headers={"X-Forwarded-For": f"9.9.9.{i}"}).status_code
        for i in range(3)
    ]
    assert codes == [200, 200, 429]


def test_client_ip_skips_trusted_hops():
    class Req:
        client = type("C", (), {"host": "10.0.0.2"})()
        headers = {"x-forwarded-for": "203.0.113.7, 10.0.0.2"}

    assert client_ip(Req(), {"10.0.0.2"}) == "203.0.113.7"
    assert client_ip(Req(), set()) == "10.0.0.2"


# --------------------------------------------------------------------------- app hygiene


def test_security_headers_request_id_and_readiness(client: TestClient):
    res = client.get("/api/health/ready")
    assert res.status_code == 200
    assert res.json()["database"] == "sqlite"
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert len(res.headers["X-Request-ID"]) >= 8
    echoed = client.get("/health", headers={"X-Request-ID": "trace-abc-12345"})
    assert echoed.headers["X-Request-ID"] == "trace-abc-12345"


# --------------------------------------------------------------------------- ownership


def test_cannot_reference_another_users_syllabus_node(client: TestClient):
    owner = auth_headers(client, "owner@example.com")
    intruder = auth_headers(client, "intruder@example.com")
    node = client.post(
        "/api/syllabus/nodes",
        headers=owner,
        json={"title": "Private Topic", "node_type": "topic"},
    )
    assert node.status_code == 201
    node_id = node.json()["id"]

    assert (
        client.post(
            "/api/tutor/sessions",
            headers=intruder,
            json={"title": "x", "syllabus_node_id": node_id},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/practice/generate",
            headers=intruder,
            json={"topic_name": "x", "topic_id": node_id, "num_questions": 1},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/revision/schedule",
            headers=intruder,
            json={"topic_name": "x", "topic_id": node_id},
        ).status_code
        == 404
    )
    # The owner can still use their own node.
    assert (
        client.post(
            "/api/tutor/sessions",
            headers=owner,
            json={"title": "x", "syllabus_node_id": node_id},
        ).status_code
        == 201
    )


# --------------------------------------------------------------------------- ingestion


def test_oversized_upload_rejected_with_413(client: TestClient, monkeypatch):
    headers = auth_headers(client, "big@example.com")
    monkeypatch.setattr(settings, "MAX_UPLOAD_SIZE_MB", 0)
    res = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("notes.txt", b"some study text", "text/plain")},
    )
    assert res.status_code == 413


def test_internal_errors_are_not_leaked_to_users(client: TestClient, monkeypatch):
    headers = auth_headers(client, "leak@example.com")

    def boom(*_args, **_kwargs):
        raise RuntimeError("connection refused to C:\\secret\\chroma at 10.1.2.3")

    monkeypatch.setattr(document_processor, "index_document_pages", boom)
    doc = upload_and_wait(
        client,
        headers,
        endpoint="/api/documents/notes",
        json={"title": "T", "content": "Some study notes here.", "source_type": "notes"},
    )
    assert doc["status"] == "failed"
    assert doc["error_message"] == document_processor.GENERIC_PROCESSING_ERROR
    assert "secret" not in doc["error_message"]


def test_reprocess_rejected_while_in_flight(client: TestClient):
    from app.core.database import SessionLocal

    headers = auth_headers(client, "busy@example.com")
    doc = upload_and_wait(
        client,
        headers,
        endpoint="/api/documents/notes",
        json={"title": "T", "content": "Some study notes here.", "source_type": "notes"},
    )
    with SessionLocal() as db:
        row = db.get(Document, doc["id"])
        row.status = "processing"
        db.commit()
    res = client.post(f"/api/documents/{doc['id']}/reprocess", headers=headers)
    assert res.status_code == 409


def test_interrupted_jobs_are_marked_failed_on_startup(client: TestClient):
    from app.core.database import SessionLocal

    headers = auth_headers(client, "crash@example.com")
    doc = upload_and_wait(
        client,
        headers,
        endpoint="/api/documents/notes",
        json={"title": "T", "content": "Some study notes here.", "source_type": "notes"},
    )
    with SessionLocal() as db:
        db.get(Document, doc["id"]).status = "processing"
        db.commit()
    assert recover_interrupted_jobs() == 1
    detail = client.get(f"/api/documents/{doc['id']}", headers=headers).json()
    assert detail["status"] == "failed"
    assert detail["error_message"] == INTERRUPTED_MESSAGE


def test_pdf_page_cap(tmp_path, monkeypatch):
    import pymupdf

    pdf = pymupdf.open()
    for _ in range(3):
        pdf.new_page()
    path = tmp_path / "many.pdf"
    pdf.save(str(path))
    monkeypatch.setattr(settings, "MAX_PDF_PAGES", 2)
    with pytest.raises(document_processor.IngestionError, match="limit is 2"):
        document_processor.extract_from_pdf(path)


# --------------------------------------------------------------------------- SSRF


def _fake_dns(mapping: dict[str, str]):
    def resolver(host, port, *args, **kwargs):
        if host not in mapping:
            raise socket.gaierror("unknown host")
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (mapping[host], port))]

    return resolver


def test_ssrf_blocks_private_ranges_and_odd_ports(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        _fake_dns({"cgnat.test": "100.64.0.1", "public.test": "93.184.216.34"}),
    )
    for bad in (
        "http://cgnat.test/",
        "file:///etc/passwd",
        "http://user:pw@public.test/",
        "http://public.test:22/",
        "http://localhost/",
    ):
        with pytest.raises(ValueError):
            document_processor.validate_safe_url(bad)
    assert document_processor.validate_safe_url("https://public.test/page")


def test_fetch_pins_ip_and_revalidates_redirects(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        _fake_dns({"public.test": "93.184.216.34", "internal.test": "10.0.0.5"}),
    )
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path == "/start":
            return httpx.Response(302, headers={"location": "http://internal.test/admin"})
        return httpx.Response(200, text="<html><title>T</title>hello</html>")

    transport = httpx.MockTransport(handler)
    # Connection is pinned to the vetted IP while Host keeps the original name.
    body, _, _ = asyncio.run(
        document_processor.fetch_public_url("http://public.test/ok", transport=transport)
    )
    assert b"hello" in body
    assert seen[0].url.host == "93.184.216.34"
    assert seen[0].headers["host"] == "public.test"

    # A redirect into a private network is refused.
    with pytest.raises(ValueError, match="Private or internal"):
        asyncio.run(
            document_processor.fetch_public_url("http://public.test/start", transport=transport)
        )


def test_fetch_enforces_streamed_byte_cap(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", _fake_dns({"public.test": "93.184.216.34"}))
    transport = httpx.MockTransport(lambda r: httpx.Response(200, content=b"x" * 5000))
    with pytest.raises(ValueError, match="exceeds"):
        asyncio.run(
            document_processor.fetch_public_url(
                "http://public.test/big", max_bytes=1000, transport=transport
            )
        )


# --------------------------------------------------------------------------- retrieval


def test_query_terms_drop_stopwords():
    assert query_terms("What is the difference between TCP and UDP?") == {"tcp", "udp"}
    assert query_terms("what is the and of") == set()


def test_stopword_overlap_does_not_count_as_grounding(client: TestClient):
    headers = auth_headers(client, "ground@example.com")
    upload_and_wait(
        client,
        headers,
        endpoint="/api/documents/notes",
        json={
            "title": "Biology",
            "content": "The mitochondria is the powerhouse of the cell and it makes ATP.",
            "source_type": "notes",
        },
    )
    sess = client.post("/api/tutor/sessions", headers=headers, json={"title": "Q"}).json()
    res = client.post(
        f"/api/tutor/sessions/{sess['id']}/ask",
        headers=headers,
        json={"question": "What is the capital city of Australia and why?"},
    )
    assert res.status_code == 200
    msg = res.json()["assistant_message"]
    assert msg["grounding_status"] == "insufficient_material"
    assert msg["citations_json"] == []


def test_tutor_does_not_fabricate_study_minutes(client: TestClient):
    headers = auth_headers(client, "minutes@example.com")
    sess = client.post("/api/tutor/sessions", headers=headers, json={"title": "Q"}).json()
    client.post(
        f"/api/tutor/sessions/{sess['id']}/ask",
        headers=headers,
        json={"question": "Explain photosynthesis"},
    )
    assert client.get("/api/progress/study-sessions", headers=headers).json() == []


# --------------------------------------------------------------------------- models


def test_model_allowlist_ignores_unlisted_models(monkeypatch):
    from app.services.llm_provider import OllamaProvider

    monkeypatch.setattr(settings, "ALLOWED_MODELS", "qwen2.5:3b")
    provider = OllamaProvider(default_model="qwen2.5:3b")
    available = ["qwen2.5:3b", "llama3.1:70b"]
    assert provider._resolve_model("llama3.1:70b", available) == "qwen2.5:3b"
    monkeypatch.setattr(settings, "ALLOWED_MODELS", "")
    assert provider._resolve_model("llama3.1:70b", available) == "llama3.1:70b"


# --------------------------------------------------------------------------- syllabus sampling


def test_syllabus_sampling_covers_every_document_end_to_end():
    from types import SimpleNamespace

    from app.services.syllabus_service import sample_chunks_for_outline

    chunks = [
        SimpleNamespace(
            document_id=doc,
            chunk_index=i,
            section_title=f"{doc} Chapter {i // 20}" if i % 20 == 0 else None,
        )
        for doc in ("A", "B", "C")
        for i in range(200)
    ]
    picked = sample_chunks_for_outline(chunks, 30)
    assert len(picked) == 30
    assert {c.document_id for c in picked} == {"A", "B", "C"}
    # Every document contributes chunks from its last stretch, not just its opening pages.
    for doc in ("A", "B", "C"):
        assert max(c.chunk_index for c in picked if c.document_id == doc) >= 150
