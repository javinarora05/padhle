import asyncio
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from app.api import (
    auth,
    dashboard,
    documents,
    practice,
    progress,
    resources,
    revision,
    syllabus,
    tutor,
)
from app.api import settings as settings_router
from app.core.config import settings
from app.core.database import SessionLocal, engine
from app.core.logging import get_logger, request_id_var, setup_logging
from app.core.rate_limit import RateLimitMiddleware
from app.services.embedding_service import get_embedding_service
from app.services.llm_provider import get_llm_provider
from app.workers.ingestion_worker import recover_interrupted_jobs

logger = get_logger(__name__)


def _init_error_tracking() -> None:
    """Send unhandled errors to Sentry (or any Sentry-compatible service) when configured."""
    if not settings.SENTRY_DSN:
        return
    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.ENVIRONMENT,
        release=f"padhle-beta@{app.version}",
        traces_sample_rate=settings.SENTRY_TRACES_SAMPLE_RATE,
        # Never ship user identity, request bodies (student notes, passwords), local variables or
        # SQL parameters; headers/cookies keep Sentry's default sensitive-value scrubbing.
        data_collection={
            "user_info": False,
            "http_bodies": [],
            "stack_frame_variables": False,
            "database_query_data": False,
        },
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    setup_logging(settings.DEBUG, json_logs=not settings.is_development)
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    Path(settings.CHROMA_DIR).mkdir(parents=True, exist_ok=True)
    import app.models  # noqa: F401  (register mappers)

    # Schema is owned by Alembic (`alembic upgrade head`); never create_all here, it hides
    # missing migrations.
    await run_in_threadpool(recover_interrupted_jobs)
    # Warm the embedding model in the background so the first upload/question isn't slow.
    warmup = asyncio.create_task(asyncio.to_thread(get_embedding_service()._load_model))
    yield
    warmup.cancel()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.2.0",
    description="Privacy-focused personalized local AI tutor API",
    lifespan=lifespan,
    docs_url="/docs" if settings.is_development else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.is_development else None,
)

_init_error_tracking()

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,  # refresh cookie on /api/auth (same-origin in production)
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    expose_headers=["X-Request-ID", "Retry-After"],
)
app.add_middleware(
    RateLimitMiddleware,
    requests_per_minute=settings.RATE_LIMIT_PER_MINUTE,
    auth_requests_per_minute=settings.AUTH_RATE_LIMIT_PER_MINUTE,
    trusted_proxies=settings.trusted_proxies_list,
)

_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store",
}


@app.middleware("http")
async def request_context(request: Request, call_next):
    """Attach a request ID, security headers and an access log line to every request."""
    incoming = request.headers.get("x-request-id", "")
    rid = incoming if 8 <= len(incoming) <= 64 and incoming.isascii() else uuid.uuid4().hex
    token = request_id_var.set(rid)
    start = time.perf_counter()
    try:
        response = await call_next(request)
    finally:
        request_id_var.reset(token)
    elapsed_ms = (time.perf_counter() - start) * 1000
    response.headers["X-Request-ID"] = rid
    for k, v in _SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if request.url.path not in ("/health", "/api/health"):
        logger.info(
            "%s %s -> %s in %.0fms",
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
            extra={"request_id": rid},
        )
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # Never leak stack traces or internal details to clients.
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Something went wrong on our side. Please try again."},
    )


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(documents.router)
app.include_router(syllabus.router)
app.include_router(tutor.router)
app.include_router(practice.router)
app.include_router(progress.router)
app.include_router(revision.router)
app.include_router(resources.router)
app.include_router(settings_router.router)


@app.get("/health")
@app.get("/api/health")
async def health():
    """Liveness probe: cheap, no external dependencies."""
    return {"status": "ok", "app": settings.APP_NAME}


def _db_ping() -> bool:
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        return True
    except Exception:
        logger.exception("Readiness DB check failed")
        return False


@app.get("/api/health/ready")
async def readiness():
    """Readiness probe: database must be reachable; Ollama is reported but optional."""
    db_ok = await run_in_threadpool(_db_ping)
    llm_health = await get_llm_provider().health_check()
    body = {
        "status": "ok" if db_ok else "degraded",
        "database": engine.dialect.name if db_ok else "unreachable",
        "ollama_available": llm_health.available,
        "active_model": llm_health.active_model,
    }
    return JSONResponse(status_code=200 if db_ok else 503, content=body)
