import json

import httpx
import pytest
from pydantic import BaseModel

from app.services.llm_provider import OllamaProvider


class _DummySchema(BaseModel):
    answer: str
    score: int


@pytest.mark.asyncio
async def test_ollama_provider_uses_chat_endpoint_with_num_predict(monkeypatch):
    captured: list[tuple[str, dict]] = []

    class FakeResponse:
        def __init__(self, status_code: int, body: dict):
            self.status_code = status_code
            self._body = body

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError("HTTP error")

        def json(self):
            return self._body

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url: str):
            return FakeResponse(200, {"models": [{"name": "qwen2.5:3b"}]})

        async def post(self, url: str, json: dict):
            captured.append((url, json))
            if "format" in json:
                content = '{"answer": "ok", "score": 95}'
            else:
                content = "Hello student"
            return FakeResponse(200, {"message": {"content": content}})

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    provider = OllamaProvider(base_url="http://localhost:11434", default_model="qwen2.5:3b", num_ctx=2048)

    text, model = await provider.generate("Explain trees", system_prompt="Be concise")
    assert text == "Hello student"
    assert model == "qwen2.5:3b"
    assert captured[0][0].endswith("/api/chat")
    assert captured[0][1]["options"]["num_predict"] == 1024

    parsed, model2 = await provider.generate_structured("Grade this", _DummySchema)
    assert parsed.answer == "ok"
    assert parsed.score == 95
    assert model2 == "qwen2.5:3b"
    assert captured[1][0].endswith("/api/chat")
    assert "format" in captured[1][1]
    assert json.loads(json.dumps(captured[1][1]["format"]))["title"] == "_DummySchema"
    assert captured[1][1]["options"]["num_predict"] == 1536
