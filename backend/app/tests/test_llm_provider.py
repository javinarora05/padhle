import json

import httpx
import pytest
from pydantic import BaseModel

from app.services.llm_provider import LLMUnavailableError, OllamaProvider


class _DummySchema(BaseModel):
    answer: str
    score: int


@pytest.mark.asyncio
async def test_ollama_provider_chat_regular_and_structured_limits(monkeypatch):
    captured: list[tuple[str, dict]] = []

    class FakeResponse:
        def __init__(self, status_code: int, body: dict):
            self.status_code = status_code
            self._body = body
            self.text = json.dumps(body)

        def raise_for_status(self):
            if self.status_code >= 400:
                req = httpx.Request("POST", "http://localhost:11434/api/chat")
                raise httpx.HTTPStatusError("HTTP error", request=req, response=self)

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

    provider = OllamaProvider(
        base_url="http://localhost:11434",
        default_model="qwen2.5:3b",
        num_ctx=2048,
        num_predict=768,
        structured_num_predict=1200,
    )

    text, model = await provider.generate("Explain trees", system_prompt="Be concise")
    assert text == "Hello student"
    assert model == "qwen2.5:3b"
    assert captured[0][0].endswith("/api/chat")
    assert captured[0][1]["messages"] == [
        {"role": "system", "content": "Be concise"},
        {"role": "user", "content": "Explain trees"},
    ]
    assert captured[0][1]["options"]["num_ctx"] == 2048
    assert captured[0][1]["options"]["num_predict"] == 768

    parsed, model2 = await provider.generate_structured(
        "Grade this",
        _DummySchema,
        history=[
            {"role": "user", "content": "Hi"},
            {"role": "assistant", "content": "Hello"},
        ],
    )
    assert parsed.answer == "ok"
    assert parsed.score == 95
    assert model2 == "qwen2.5:3b"
    assert captured[1][0].endswith("/api/chat")
    assert [m["role"] for m in captured[1][1]["messages"]] == [
        "system",
        "user",
        "assistant",
        "user",
    ]
    assert captured[1][1]["options"]["num_predict"] == 1200
    assert captured[1][1]["format"]["title"] == "_DummySchema"


@pytest.mark.asyncio
async def test_ollama_provider_structured_retry_and_role_handling(monkeypatch):
    calls = {"post": 0}

    class FakeResponse:
        def __init__(self, body: dict):
            self._body = body
            self.status_code = 200
            self.text = json.dumps(body)

        def raise_for_status(self):
            return None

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
            return FakeResponse({"models": [{"name": "qwen2.5:3b"}]})

        async def post(self, url: str, json: dict):
            calls["post"] += 1
            if calls["post"] == 1:
                return FakeResponse({"message": {"content": "not valid json"}})
            return FakeResponse(
                {"message": {"content": '```json\n{"answer":"fixed","score":88}\n```'}}
            )

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    provider = OllamaProvider(default_model="qwen2.5:3b")

    parsed, _ = await provider.generate_structured("Test retry", _DummySchema, max_retries=1)
    assert calls["post"] == 2
    assert parsed.answer == "fixed"
    assert parsed.score == 88


@pytest.mark.asyncio
async def test_ollama_provider_timeout_and_http_error_reporting(monkeypatch):
    class TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url: str):
            class R:
                def raise_for_status(self):
                    return None

                def json(self):
                    return {"models": [{"name": "qwen2.5:3b"}]}

            return R()

        async def post(self, url: str, json: dict):
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(httpx, "AsyncClient", TimeoutClient)
    provider = OllamaProvider(default_model="qwen2.5:3b", timeout_seconds=15)

    with pytest.raises(LLMUnavailableError, match="timed out after 15s"):
        await provider.generate("Hello")

    class ErrorResponse:
        status_code = 500
        text = "runner crashed"

        def raise_for_status(self):
            req = httpx.Request("POST", "http://localhost:11434/api/chat")
            raise httpx.HTTPStatusError("500", request=req, response=self)

    class HttpErrClient(TimeoutClient):
        async def post(self, url: str, json: dict):
            return ErrorResponse()

    monkeypatch.setattr(httpx, "AsyncClient", HttpErrClient)
    with pytest.raises(LLMUnavailableError, match="HTTP 500"):
        await provider.chat(
            [{"role": "assistant", "content": "prev"}, {"role": "user", "content": "hi"}]
        )


@pytest.mark.asyncio
async def test_ollama_model_fallback_and_offline_health(monkeypatch):
    class OfflineClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url: str):
            raise httpx.ConnectError("Connection refused")

    monkeypatch.setattr(httpx, "AsyncClient", OfflineClient)
    provider = OllamaProvider(default_model="qwen2.5:3b")
    health = await provider.health_check()
    assert health.available is False
    assert health.active_model == "qwen2.5:3b"

    resolved = provider._resolve_model("missing:7b", ["qwen2.5:3b"])
    assert resolved == "qwen2.5:3b"
