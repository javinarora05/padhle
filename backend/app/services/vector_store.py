from pathlib import Path
from typing import Any

import chromadb

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class VectorStore:
    """ChromaDB wrapper with strict per-user metadata filtering."""

    COLLECTION_NAME = "padhle_study_chunks"

    def __init__(self, persist_dir: str | None = None):
        path = Path(persist_dir or settings.CHROMA_DIR)
        path.mkdir(parents=True, exist_ok=True)
        self._client = chromadb.PersistentClient(path=str(path))
        self._collection = self._client.get_or_create_collection(
            name=self.COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )

    def upsert_chunks(
        self,
        chunk_ids: list[str],
        embeddings: list[list[float]],
        documents: list[str],
        metadatas: list[dict[str, Any]],
    ) -> None:
        if not chunk_ids:
            return
        self._collection.upsert(
            ids=chunk_ids,
            embeddings=embeddings,
            documents=documents,
            metadatas=metadatas,
        )

    def query_user_chunks(
        self,
        user_id: str,
        query_embedding: list[float],
        top_k: int = 6,
        document_ids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        if self._collection.count() == 0:
            return []

        if document_ids:
            where_filter: dict[str, Any] = {
                "$and": [
                    {"user_id": {"$eq": user_id}},
                    {"document_id": {"$in": document_ids}},
                ]
            }
        else:
            where_filter = {"user_id": {"$eq": user_id}}

        try:
            res = self._collection.query(
                query_embeddings=[query_embedding],
                n_results=top_k,
                where=where_filter,
                include=["documents", "metadatas", "distances"],
            )
        except Exception as exc:
            logger.warning("Chroma query returned empty/error for user %s: %s", user_id, exc)
            return []

        ids = (res.get("ids") or [[]])[0]
        docs = (res.get("documents") or [[]])[0]
        metas = (res.get("metadatas") or [[]])[0]
        dists = (res.get("distances") or [[]])[0]

        results: list[dict[str, Any]] = []
        for cid, doc, meta, dist in zip(ids, docs, metas, dists, strict=False):
            # Defense-in-depth: verify user_id match on returned metadata
            if meta.get("user_id") != user_id:
                continue
            similarity = max(0.0, min(1.0, 1.0 - float(dist)))
            results.append(
                {
                    "chunk_id": cid,
                    "content": doc,
                    "metadata": meta,
                    "similarity": round(similarity, 4),
                }
            )
        return results

    def delete_document_chunks(self, user_id: str, document_id: str) -> None:
        try:
            self._collection.delete(
                where={
                    "$and": [
                        {"user_id": {"$eq": user_id}},
                        {"document_id": {"$eq": document_id}},
                    ]
                }
            )
        except Exception as exc:
            logger.warning("Failed deleting vectors for document %s: %s", document_id, exc)

    def count_for_user(self, user_id: str) -> int:
        try:
            res = self._collection.get(where={"user_id": {"$eq": user_id}}, include=[])
            return len(res.get("ids") or [])
        except Exception:
            return 0


_vector_store: VectorStore | None = None


def get_vector_store() -> VectorStore:
    global _vector_store
    if _vector_store is None:
        _vector_store = VectorStore()
    return _vector_store


def set_vector_store(store: VectorStore) -> None:
    global _vector_store
    _vector_store = store
