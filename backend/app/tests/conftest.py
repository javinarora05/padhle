import os
import tempfile
from pathlib import Path

# Force deterministic lightweight embedding fallback & isolated test dirs before importing app
_TEST_ROOT = Path(tempfile.mkdtemp(prefix="padhle_beta_test_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_TEST_ROOT / 'test.db').as_posix()}"
os.environ["UPLOAD_DIR"] = str(_TEST_ROOT / "uploads")
os.environ["CHROMA_DIR"] = str(_TEST_ROOT / "chroma")
os.environ["OLLAMA_BASE_URL"] = "http://127.0.0.1:59999"  # unreachable by default in unit tests
os.environ["RATE_LIMIT_PER_MINUTE"] = "10000"
os.environ["AUTH_RATE_LIMIT_PER_MINUTE"] = "10000"
os.environ["ENVIRONMENT"] = "test"

import pytest
from fastapi.testclient import TestClient

from app.core.database import Base, engine
from app.main import app
from app.services.embedding_service import get_embedding_service
from app.services.llm_provider import (
    LLMHealth,
    LLMProvider,
    LLMUnavailableError,
    OllamaProvider,
    set_llm_provider,
)
from app.services.vector_store import VectorStore, set_vector_store


class OfflineMockProvider(LLMProvider):
    async def health_check(self, preferred_model: str | None = None) -> LLMHealth:
        return LLMHealth(
            available=False,
            provider="ollama",
            base_url="http://127.0.0.1:59999",
            active_model=preferred_model or "qwen2.5:3b",
            available_models=[],
            error="Simulated offline Ollama",
        )

    async def generate(
        self,
        prompt: str,
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.2,
    ):
        raise LLMUnavailableError("Simulated offline Ollama")

    async def chat(
        self, messages: list[dict[str, str]], model: str | None = None, temperature: float = 0.2
    ):
        raise LLMUnavailableError("Simulated offline Ollama")

    async def generate_structured(
        self,
        prompt: str,
        schema,
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.1,
        max_retries: int = 2,
    ):
        raise LLMUnavailableError("Simulated offline Ollama")


@pytest.fixture(autouse=True)
def reset_environment():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    # Pin deterministic hash embeddings so unit tests run fast offline without downloading HF weights
    embedder = get_embedding_service()
    embedder._backend = "deterministic-hash-fallback"
    embedder._model = None

    set_vector_store(VectorStore(persist_dir=str(_TEST_ROOT / "chroma")))
    set_llm_provider(OfflineMockProvider())
    yield
    set_llm_provider(OllamaProvider())


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def auth_headers(client: TestClient, email: str, name: str = "Test Student") -> dict[str, str]:
    res = client.post(
        "/api/auth/register",
        json={"email": email, "full_name": name, "password": "StrongPassword123!"},
    )
    assert res.status_code == 201, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def upload_and_wait(client: TestClient, headers: dict[str, str], **kwargs) -> dict:
    """POST to an ingestion endpoint and return the document after background processing.

    TestClient runs BackgroundTasks before returning, so a follow-up GET sees the final state.
    """
    endpoint = kwargs.pop("endpoint", "/api/documents/upload")
    res = client.post(endpoint, headers=headers, **kwargs)
    assert res.status_code == 202, res.text
    assert res.json()["status"] == "pending"
    detail = client.get(f"/api/documents/{res.json()['id']}", headers=headers)
    assert detail.status_code == 200, detail.text
    return detail.json()
