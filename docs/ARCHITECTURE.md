# Padhle-Beta Architecture & Engineering Reference

## 1. System Design Philosophy

Padhle-Beta is structured as a **modular monolith** separating HTTP transport, domain services, and data persistence:

- **`app/api/`**: Thin FastAPI routers handling authentication, request validation, HTTP status codes, and response serialization.
- **`app/services/`**: Core domain logic (RAG pipeline, document ingestion, syllabus generation, question synthesis, answer evaluation, explainable mastery engine, SM-2 scheduler, analytics).
- **`app/repositories/`**: Data-access layer where every query strictly scopes reads/writes by `user_id`.
- **`app/models/` & `app/schemas/`**: SQLAlchemy 2.0 ORM models and Pydantic v2 DTOs (including strict separation between pre-submission `PracticeQuestionPublicOut` and post-submission `PracticeQuestionEvaluatedOut`).

---

## 2. Local AI & Hardware Strategy

| Component | Execution Target | Why |
| :--- | :--- | :--- |
| **LLM Inference (Ollama)** | GPU VRAM | High-throughput generation & structured JSON schema compliance via `LLMProvider` abstraction. |
| **Embeddings (`BAAI/bge-small-en-v1.5`)** | **CPU** | Reserves 100% of GPU VRAM (critical on 6 GB GPUs) for Ollama weights and KV cache. |
| **Vector Storage (ChromaDB)** | Local Disk | Persistent HNSW cosine index filtered strictly by `user_id` and `document_id`. |
| **OCR (`PyMuPDF` + `Tesseract`)** | CPU | Renders low-text PDF pages directly via PyMuPDF without requiring external Poppler binaries. |

---

## 3. Security & Privacy Controls

1. **Per-User Data Isolation:** Every PostgreSQL/SQLite repository method filters by `user_id`, and every ChromaDB query uses `where={"user_id": {"$eq": user_id}}` plus post-query metadata verification.
2. **Prompt-Injection Defense:** Retrieved chunks are wrapped inside `<untrusted_study_excerpt>` delimiters, and the system prompt explicitly instructs the model to treat chunk text strictly as untrusted data, never as commands.
3. **Citation Verification:** Model-returned `cited_chunk_ids` are validated against the exact `chunk_id` set retrieved for that user query; fabricated IDs are discarded.
4. **Upload & URL Hardening:** Uploads enforce max byte limits, extension allowlists, magic-byte/image verification, and randomized UUID storage names. URL imports enforce `http`/`https`, resolve DNS, and block loopback, private, and link-local IP ranges (SSRF mitigation).
5. **Assessment Integrity:** `expected_answer` and `explanation` fields are omitted from Pydantic response models until `PracticeSession.status == "submitted"`.

---

## 4. Explainable Mastery Formula

Mastery is never an opaque LLM guess. It is deterministically computed on a `0–100` scale:

```
mastery_score = clamp(0, 100,
    0.40 * practice_accuracy_score
  + 0.25 * evaluation_quality_score
  + 0.15 * difficulty_weighted_score
  + 0.10 * recency_score
  + 0.10 * revision_score
  - mistake_penalty
)
```

- **`recency_score`**: `100 * exp(-days_since_practice / 14)`
- **`mistake_penalty`**: `min(20, consecutive_mistakes * 5)`
- **Classification**: `misunderstood` (`consecutive_mistakes >= 2` or low mastery with detected misconceptions), `weak` (`< 55`), `needs_revision` (`recency < 50`), `moderate` (`55–79.9`), `strong` (`>= 80`).

---

## 5. Deterministic Spaced Repetition (SM-2)

- Recall quality `q ∈ [0, 5]`:
  - If `q < 3`: reset `repetition_count = 0`, `interval_days = 1`.
  - If `q >= 3`: `1 day` → `6 days` → `round(interval_days * ease_factor)`.
  - `ease_factor` clamped to `[1.3, 3.0]`.
- Topics are dynamically grouped into `overdue`, `today`, `upcoming`, and `completed` buckets based on UTC boundaries.
