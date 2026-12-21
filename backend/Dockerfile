# syntax=docker/dockerfile:1.7

# ---------- build stage: resolve wheels into a venv ----------
FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

WORKDIR /build
COPY pyproject.toml ./
# CPU-only torch keeps the image ~2 GB smaller; the GPU is reserved for Ollama.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
 && python -c "import tomllib; print('\n'.join(tomllib.load(open('pyproject.toml','rb'))['project']['dependencies']))" > requirements.txt \
 && pip install -r requirements.txt

# Bake the embedding model into the image so startup never downloads from the internet.
ARG EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
ENV HF_HOME=/opt/hf
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('${EMBEDDING_MODEL}', device='cpu')"

# ---------- runtime stage ----------
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr \
        libgl1 \
        curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin padhle

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder --chown=padhle:padhle /opt/hf /opt/hf

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/opt/hf \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    ENVIRONMENT=production \
    UPLOAD_DIR=/app/data/uploads \
    CHROMA_DIR=/app/data/chroma

WORKDIR /app
COPY --chown=padhle:padhle alembic.ini ./
COPY --chown=padhle:padhle alembic ./alembic
COPY --chown=padhle:padhle app ./app
RUN rm -rf app/tests && mkdir -p /app/data/uploads /app/data/chroma && chown -R padhle:padhle /app/data

USER padhle
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/api/health/ready || exit 1

# One worker on purpose: the rate limiter, background ingestion queue and embedded Chroma are
# per-process. Scale with more CPU per container, or move those to shared services first.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --timeout-graceful-shutdown 30"]
