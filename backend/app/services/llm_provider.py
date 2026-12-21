import json
import re
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

T = TypeVar("T", bound=BaseModel)


class LLMUnavailableError(RuntimeError):
    """Raised when the configured local LLM provider cannot be reached or fails."""


@dataclass
class LLMHealth:
    available: bool
    provider: str
    base_url: str
    active_model: str
    available_models: list[str]
    error: str | None = None


class LLMProvider(ABC):
    """Configurable model provider abstraction."""

    @abstractmethod
    async def health_check(self, preferred_model: str | None = None) -> LLMHealth: ...

    @abstractmethod
    async def generate(
        self,
        prompt: str,
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        """Return (text, model_used)."""

    @abstractmethod
    async def chat(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        """Return (assistant_reply, model_used)."""

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, AsyncIterator[str]]:
        """Return (model_used, async iterator of text deltas).

        Default: non-streaming providers yield the whole reply as one delta. Raises
        LLMUnavailableError before returning if the model can't be reached.
        """
        reply, used = await self.chat(messages, model=model, temperature=temperature)

        async def _once() -> AsyncIterator[str]:
            yield reply

        return used, _once()

    @abstractmethod
    async def generate_structured(
        self,
        prompt: str,
        schema: type[T],
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.1,
        max_retries: int = 2,
    ) -> tuple[T, str]:
        """Generate JSON validated against a Pydantic schema."""


def _extract_json_payload(raw: str) -> str:
    """Extract a JSON object or array from model output, stripping markdown fences if present."""
    cleaned = raw.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, flags=re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    # Find outermost braces or brackets
    first_obj = cleaned.find("{")
    first_arr = cleaned.find("[")
    if first_obj == -1 and first_arr == -1:
        return cleaned
    if first_arr != -1 and (first_obj == -1 or first_arr < first_obj):
        end = cleaned.rfind("]")
        return cleaned[first_arr : end + 1] if end != -1 else cleaned[first_arr:]
    end = cleaned.rfind("}")
    return cleaned[first_obj : end + 1] if end != -1 else cleaned[first_obj:]


class OllamaProvider(LLMProvider):
    """Local Ollama HTTP API provider using /api/chat with configurable limits and fallback."""

    _VALID_ROLES = {"system", "user", "assistant"}

    def __init__(
        self,
        base_url: str | None = None,
        default_model: str | None = None,
        timeout_seconds: int | None = None,
        num_ctx: int | None = None,
        num_predict: int | None = None,
        structured_num_predict: int | None = None,
    ):
        self.base_url = (base_url or settings.OLLAMA_BASE_URL).rstrip("/")
        self.default_model = default_model or settings.OLLAMA_DEFAULT_MODEL
        self.timeout = timeout_seconds or settings.OLLAMA_TIMEOUT_SECONDS
        self.num_ctx = num_ctx or settings.OLLAMA_NUM_CTX
        self.num_predict = num_predict or settings.OLLAMA_NUM_PREDICT
        self.structured_num_predict = (
            structured_num_predict or settings.OLLAMA_STRUCTURED_NUM_PREDICT
        )

    def _chat_timeout(self) -> httpx.Timeout:
        return httpx.Timeout(timeout=float(self.timeout), connect=5.0)

    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(3.0, connect=0.6)) as client:
            resp = await client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            return [m["name"] for m in data.get("models", []) if "name" in m]

    @staticmethod
    def is_model_allowed(model: str | None) -> bool:
        allowlist = settings.allowed_models_list
        return not model or not allowlist or model in allowlist

    def _resolve_model(self, requested: str | None, available: list[str]) -> str:
        if requested and not self.is_model_allowed(requested):
            # Users may not force arbitrary (e.g. huge) models onto the shared GPU.
            logger.info("Ignoring non-allowlisted model request %r", requested)
            requested = None
        candidates = [requested, self.default_model, *settings.fallback_models_list]
        for cand in candidates:
            if not cand:
                continue
            if not available or cand in available:
                return cand
            # Match tagless prefix (e.g., qwen2.5:3b matches qwen2.5:3b-instruct)
            base = cand.split(":")[0]
            for avail in available:
                if avail == cand or avail.startswith(base + ":"):
                    return avail
        return available[0] if available else (requested or self.default_model)

    async def health_check(self, preferred_model: str | None = None) -> LLMHealth:
        try:
            models = await self.list_models()
            active = self._resolve_model(preferred_model, models)
            return LLMHealth(
                available=True,
                provider="ollama",
                base_url=self.base_url,
                active_model=active,
                available_models=models,
            )
        except Exception as exc:
            return LLMHealth(
                available=False,
                provider="ollama",
                base_url=self.base_url,
                active_model=preferred_model or self.default_model,
                available_models=[],
                error=str(exc),
            )

    async def _choose_model(self, requested: str | None) -> str:
        try:
            available = await self.list_models()
            if not available:
                raise LLMUnavailableError(
                    "Ollama is running, but no models are installed. Pull one with `ollama pull qwen2.5:3b`."
                )
            return self._resolve_model(requested, available)
        except LLMUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            raise LLMUnavailableError(
                f"Timed out checking available Ollama models at {self.base_url}."
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise LLMUnavailableError(
                f"Ollama model discovery failed with HTTP {exc.response.status_code}."
            ) from exc
        except Exception as exc:
            raise LLMUnavailableError(f"Ollama is unavailable at {self.base_url}: {exc}") from exc

    @classmethod
    def _normalize_messages(cls, messages: list[dict[str, str]]) -> list[dict[str, str]]:
        normalized: list[dict[str, str]] = []
        for msg in messages:
            role = (msg.get("role") or "user").strip().lower()
            if role not in cls._VALID_ROLES:
                role = "user"
            content = (msg.get("content") or "").strip()
            if content:
                normalized.append({"role": role, "content": content})
        if not normalized:
            raise ValueError("At least one non-empty message is required.")
        return normalized

    @staticmethod
    def _build_messages(
        prompt: str,
        system_prompt: str = "",
        history: list[dict[str, str]] | None = None,
    ) -> list[dict[str, str]]:
        messages: list[dict[str, str]] = []
        if system_prompt.strip():
            messages.append({"role": "system", "content": system_prompt.strip()})
        if history:
            for item in history:
                role = (item.get("role") or "").strip().lower()
                content = (item.get("content") or "").strip()
                if role in ("user", "assistant") and content:
                    messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": prompt})
        return messages

    async def _post_chat(self, payload: dict, chosen_model: str, operation: str) -> str:
        try:
            async with httpx.AsyncClient(timeout=self._chat_timeout()) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
        except httpx.TimeoutException as exc:
            raise LLMUnavailableError(
                f"Ollama {operation} timed out after {self.timeout}s for model '{chosen_model}'."
            ) from exc
        except httpx.ConnectError as exc:
            raise LLMUnavailableError(
                f"Could not connect to Ollama at {self.base_url} during {operation}."
            ) from exc
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text[:300].strip() if exc.response is not None else str(exc)
            raise LLMUnavailableError(
                f"Ollama {operation} returned HTTP {exc.response.status_code} ({chosen_model}): {detail}"
            ) from exc
        except Exception as exc:
            raise LLMUnavailableError(f"Ollama {operation} failed ({chosen_model}): {exc}") from exc

        content = data.get("message", {}).get("content", "")
        if not isinstance(content, str) or not content.strip():
            raise LLMUnavailableError(
                f"Ollama {operation} returned an empty response for model '{chosen_model}'."
            )
        return content.strip()

    async def generate(
        self,
        prompt: str,
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        return await self.chat(
            messages=self._build_messages(prompt, system_prompt),
            model=model,
            temperature=temperature,
        )

    async def chat(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        normalized = self._normalize_messages(messages)
        chosen = await self._choose_model(model)
        payload = {
            "model": chosen,
            "messages": normalized,
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_ctx": self.num_ctx,
                "num_predict": self.num_predict,
            },
        }
        reply = await self._post_chat(payload, chosen, "chat")
        return reply, chosen

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, AsyncIterator[str]]:
        normalized = self._normalize_messages(messages)
        chosen = await self._choose_model(model)
        payload = {
            "model": chosen,
            "messages": normalized,
            "stream": True,
            "options": {
                "temperature": temperature,
                "num_ctx": self.num_ctx,
                "num_predict": self.num_predict,
            },
        }
        client = httpx.AsyncClient(timeout=self._chat_timeout())
        try:
            request = client.build_request("POST", f"{self.base_url}/api/chat", json=payload)
            resp = await client.send(request, stream=True)
            if resp.status_code >= 400:
                body = (await resp.aread())[:300].decode("utf-8", errors="replace")
                await resp.aclose()
                raise LLMUnavailableError(
                    f"Ollama chat returned HTTP {resp.status_code} ({chosen}): {body}"
                )
        except LLMUnavailableError:
            await client.aclose()
            raise
        except httpx.TimeoutException as exc:
            await client.aclose()
            raise LLMUnavailableError(f"Ollama chat timed out for model '{chosen}'.") from exc
        except httpx.HTTPError as exc:
            await client.aclose()
            raise LLMUnavailableError(f"Could not connect to Ollama at {self.base_url}.") from exc

        async def _deltas() -> AsyncIterator[str]:
            try:
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        data = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if data.get("error"):
                        raise LLMUnavailableError(f"Ollama stream error: {data['error']}")
                    piece = (data.get("message") or {}).get("content") or ""
                    if piece:
                        yield piece
                    if data.get("done"):
                        break
            except httpx.HTTPError as exc:
                raise LLMUnavailableError("Lost connection to Ollama mid-answer.") from exc
            finally:
                await resp.aclose()
                await client.aclose()

        return chosen, _deltas()

    async def generate_structured(
        self,
        prompt: str,
        schema: type[T],
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.1,
        max_retries: int = 2,
        history: list[dict[str, str]] | None = None,
    ) -> tuple[T, str]:
        chosen = await self._choose_model(model)
        json_schema = schema.model_json_schema()
        base_system = (
            f"{system_prompt}\n\n"
            "Return ONLY valid JSON matching the requested schema. No prose or markdown outside JSON."
        ).strip()

        last_err: Exception | None = None
        current_prompt = prompt
        for attempt in range(max_retries + 1):
            payload = {
                "model": chosen,
                "messages": self._build_messages(current_prompt, base_system, history=history),
                "format": json_schema,
                "stream": False,
                "options": {
                    "temperature": temperature,
                    "num_ctx": self.num_ctx,
                    "num_predict": self.structured_num_predict,
                },
            }
            raw = await self._post_chat(payload, chosen, "structured generation")
            try:
                extracted = _extract_json_payload(raw)
                parsed = schema.model_validate_json(extracted)
                return parsed, chosen
            except (ValidationError, json.JSONDecodeError, ValueError) as exc:
                last_err = exc
                logger.warning("Structured output validation retry %d: %s", attempt + 1, exc)
                current_prompt = (
                    f"{prompt}\n\nYour previous JSON failed schema validation with error:\n{exc}\n"
                    "Fix the JSON structure and return ONLY valid JSON."
                )

        raise ValueError(f"Model output could not satisfy {schema.__name__}: {last_err}")


_provider_instance: LLMProvider | None = None


def get_llm_provider() -> LLMProvider:
    global _provider_instance
    if _provider_instance is None:
        _provider_instance = OllamaProvider()
    return _provider_instance


def set_llm_provider(provider: LLMProvider) -> None:
    """Allow dependency/test override of the global LLM provider."""
    global _provider_instance
    _provider_instance = provider
