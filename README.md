# Padhle-Beta — Personalized Local AI Tutor

> **Your syllabus. Your pace. Your personal AI tutor.**

Padhle-Beta is a privacy-focused, adaptive AI learning platform built to run language models and embeddings locally. Students upload their own study materials and get an automatically structured syllabus, a citation-grounded RAG tutor, adaptive practice generation, anti-fluff subjective answer evaluation, explainable topic mastery tracking, and deterministic spaced-repetition scheduling.

---

## Core Capabilities

- **Study Material Ingestion (`PyMuPDF` + OCR + Web + Notes):** Supports PDFs (including automatic per-page OCR fallback via Tesseract for scanned pages), images, plain text/Markdown, pasted notes, and SSRF-hardened URL imports with metadata preservation and chunk inspection.
- **Intelligent Syllabus Generator:** Extracts hierarchical `Subject → Chapter → Topic → Subtopic` trees linked directly to verified document chunks, clearly flagging AI suggestions not directly backed by source text, with full manual editing.
- **Local AI Tutor (Hybrid RAG + Prompt-Injection Defense):** Combines ChromaDB vector search with lexical matching, wraps retrieved chunks in `<untrusted_study_excerpt>` tags, verifies all citations against retrieved chunk IDs, adapts explanations by difficulty (`beginner` / `intermediate` / `advanced`) and step-by-step mode, and explicitly admits when materials lack sufficient information.
- **Practice Generator & Anti-Fluff Evaluator:** Generates MCQ, True/False, Short Answer, Long Answer, Conceptual, Application, and Coding questions; hides expected answers until submission; grades objective questions deterministically and subjective answers via structured rubrics that penalize empty verbosity.
- **Explainable Knowledge Gap Detection:** Computes a transparent 0–100 mastery score (`40% Accuracy + 25% Answer Quality + 15% Difficulty + 10% Recency + 10% Revision - Consecutive Mistake Penalty`) and classifies topics as `strong`, `moderate`, `weak`, `misunderstood`, or `needs_revision`.
- **Deterministic SM-2 Spaced Repetition:** Schedules `Overdue`, `Due Today`, `Upcoming`, and `Completed` revision queues from actual practice outcomes and recall reviews (`0–5`), logging all sessions for real progress analytics.
- **Active Recall Study Pack & Focus Timer:** Auto-builds source-linked flashcards, exports a clean Markdown study pack (`.md`), and includes a live focus timer that records real study minutes.

---

## Architecture Overview

```
React + TypeScript + Vite (Tailwind CSS, TanStack Query, Recharts, Lucide)
                     │ REST + JWT Bearer Auth
                     ▼
FastAPI Modular Backend (Thin Routes → Services → Repositories)
  ├── LLMProvider Abstraction ──► Local Ollama (qwen2.5 / gemma3 / llama3.2)
  ├── CPU Embeddings ───────────► SentenceTransformers (BAAI/bge-small-en-v1.5)
  ├── Vector Store ─────────────► ChromaDB (per-user metadata isolation)
  └── Relational Store ─────────► PostgreSQL (or SQLite for local quickstart)
```

For full design details, security controls, and formulas, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Local Quickstart (Windows PowerShell)

### 1. Backend Setup (Python 3.12)
```powershell
cd backend
uv venv --python 3.12 .venv
.venv\Scripts\activate
uv pip install -e ".[dev]"
copy ..\.env.example .env
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend Setup (Node 22+)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### 3. Local AI (Ollama) Setup
Install Ollama from [ollama.com](https://ollama.com), then pull a model suited to your GPU VRAM:
- **6 GB VRAM (e.g., GTX 1660 Ti):** `ollama pull qwen2.5:3b` (fast) or `ollama pull qwen2.5:7b` (higher reasoning quality at 4K context)
- **8–12+ GB VRAM:** `ollama pull qwen2.5:7b` or `ollama pull gemma3:4b`

> **Graceful Offline Mode:** If Ollama is stopped or not yet installed, Padhle-Beta clearly indicates offline status in the UI and continues operating with local retrieval excerpts, structural syllabus extraction, deterministic grading rubrics, mastery tracking, and SM-2 spaced repetition.

### 4. Docker Compose (PostgreSQL + Ollama + Full Stack)
Create a `.env` next to `docker-compose.yml` with real secrets (the stack refuses to start without them):
```powershell
python -c "import secrets; print('SECRET_KEY=' + secrets.token_urlsafe(48))" > .env
python -c "import secrets; print('POSTGRES_PASSWORD=' + secrets.token_urlsafe(24))" >> .env
docker compose up --build
```
Open `http://localhost:8080`. Only the web container is published; Postgres, Ollama and the API stay on the
internal network. The default model is pulled automatically on first start. For internet-facing deployments,
terminate TLS in front of the web container and enable the HSTS header in `frontend/nginx.conf`.

**Backups:** `./scripts/backup.sh` dumps Postgres and archives uploads + the vector index into
`./backups/<timestamp>/` (verified with checksums, pruned after 30 days). Schedule it daily with cron;
restore steps are at the top of the script.

**Error tracking (optional):** set `SENTRY_DSN` to send unhandled backend errors to Sentry or any
Sentry-compatible service. User identity, request bodies, local variables and SQL parameters are never sent.

**Sessions:** sign-in issues a 15-minute access token kept only in browser memory plus an HttpOnly,
SameSite=Strict refresh cookie (30 days) that rotates on every use. Signing out revokes the session
server-side immediately, and replaying an old refresh token revokes the whole session.

> Uploads are processed in the background: the API answers `202 Accepted` with `status: "pending"`
> and the Materials page polls until the document is `completed` or `failed`.

---

## Running Automated Tests

```powershell
# Backend unit & integration tests (Pytest)
cd backend
.venv\Scripts\pytest.exe -v

# Frontend unit & component tests (Vitest + React Testing Library)
cd frontend
npx vitest run

# End-to-End browser verification (Playwright)
cd frontend
npx playwright test
```
