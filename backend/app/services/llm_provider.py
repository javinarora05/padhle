import json
import re
from abc import ABC, abstractmethod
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
    async def health_check(self, preferred_model: str | None = None) -> LLMHealth:
        ...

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
    """Local Ollama HTTP API provider with configurable models and graceful fallback."""

    def __init__(
        self,
        base_url: str | None = None,
        default_model: str | None = None,
        timeout_seconds: int | None = None,
        num_ctx: int | None = None,
    ):
        self.base_url = (base_url or settings.OLLAMA_BASE_URL).rstrip("/")
        self.default_model = default_model or settings.OLLAMA_DEFAULT_MODEL
        self.timeout = timeout_seconds or settings.OLLAMA_TIMEOUT_SECONDS
        self.num_ctx = num_ctx or settings.OLLAMA_NUM_CTX

    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(3.0, connect=0.6)) as client:
            resp = await client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            return [m["name"] for m in data.get("models", []) if "name" in m]

    def _resolve_model(self, requested: str | None, available: list[str]) -> str:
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
        except Exception as exc:
            raise LLMUnavailableError(f"Ollama is unavailable at {self.base_url}: {exc}") from exc

    async def generate(
        self,
        prompt: str,
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        chosen = await self._choose_model(model)
        payload = {
            "model": chosen,
            "prompt": prompt,
            "system": system_prompt,
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_ctx": self.num_ctx,
            },
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(f"{self.base_url}/api/generate", json=payload)
                resp.raise_for_status()
                data = resp.json()
                return data.get("response", "").strip(), chosen
        except Exception as exc:
            raise LLMUnavailableError(f"Ollama generation failed ({chosen}): {exc}") from exc

    async def chat(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        temperature: float = 0.2,
    ) -> tuple[str, str]:
        chosen = await self._choose_model(model)
        payload = {
            "model": chosen,
            "messages": messages,
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_ctx": self.num_ctx,
            },
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
                msg = data.get("message", {}).get("content", "")
                return msg.strip(), chosen
        except Exception as exc:
            raise LLMUnavailableError(f"Ollama chat failed ({chosen}): {exc}") from exc

    async def generate_structured(
        self,
        prompt: str,
        schema: type[T],
        system_prompt: str = "",
        model: str | None = None,
        temperature: float = 0.1,
        max_retries: int = 2,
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
                "prompt": current_prompt,
                "system": base_system,
                "format": json_schema,
                "stream": False,
                "options": {
                    "temperature": temperature,
                    "num_ctx": self.num_ctx,
                },
            }
            try:
                async with httpx.AsyncClient(timeout=self.timeout) as client:
                    resp = await client.post(f"{self.base_url}/api/generate", json=payload)
                    resp.raise_for_status()
                    raw = resp.json().get("response", "")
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
            except Exception as exc:
                raise LLMUnavailableError(f"Ollama structured call failed ({chosen}): {exc}") from exc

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
