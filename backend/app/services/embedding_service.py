import hashlib
import math
import re
from threading import Lock

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_FALLBACK_DIM = 384


class EmbeddingService:
    """Generates local embeddings on CPU using SentenceTransformers with safe fallback."""

    def __init__(self, model_name: str | None = None, device: str | None = None):
        self.model_name = model_name or settings.EMBEDDING_MODEL
        self.device = device or settings.EMBEDDING_DEVICE
        self._model = None
        self._backend = "uninitialized"
        self._lock = Lock()

    @property
    def backend_name(self) -> str:
        if self._backend == "uninitialized":
            return f"pending ({self.model_name})"
        return self._backend

    def _load_model(self) -> None:
        if self._backend != "uninitialized":
            return
        with self._lock:
            if self._backend != "uninitialized":
                return
            try:
                from sentence_transformers import SentenceTransformer

                # Prefer local cache first so offline runs never hang; download if online
                self._model = SentenceTransformer(self.model_name, device=self.device)
                self._backend = "sentence-transformers"
                logger.info("Loaded SentenceTransformer '%s' on %s", self.model_name, self.device)
            except Exception as exc:
                logger.warning(
                    "Falling back to deterministic local embeddings (SentenceTransformer load failed: %s)",
                    exc,
                )
                self._model = None
                self._backend = "deterministic-hash-fallback"

    @staticmethod
    def _hash_embed(text: str, dim: int = _FALLBACK_DIM) -> list[float]:
        """Deterministic n-gram + word hashed projection for offline/test environments."""
        vec = [0.0] * dim
        tokens = re.findall(r"[a-z0-9]+", text.lower())
        if not tokens:
            vec[0] = 1.0
            return vec
        features = list(tokens) + [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
        for feat in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "little") % dim
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vec[idx] += sign
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        self._load_model()
        if self._model is not None:
            vectors = self._model.encode(
                texts,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            return [v.tolist() for v in vectors]
        return [self._hash_embed(t) for t in texts]

    def embed_query(self, query: str) -> list[float]:
        return self.embed_texts([query])[0]


_embedding_service: EmbeddingService | None = None


def get_embedding_service() -> EmbeddingService:
    global _embedding_service
    if _embedding_service is None:
        _embedding_service = EmbeddingService()
    return _embedding_service
