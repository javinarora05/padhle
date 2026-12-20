from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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
from app.core.database import Base, engine
from app.core.logging import setup_logging
from app.core.rate_limit import RateLimitMiddleware
from app.services.llm_provider import get_llm_provider


@asynccontextmanager
async def lifespan(_app: FastAPI):
    setup_logging(settings.DEBUG)
    if (
        settings.ENVIRONMENT == "production"
        and "dev-only-change-in-production" in settings.SECRET_KEY
    ):
        raise RuntimeError("SECRET_KEY must be set to a strong secret in production.")
    import app.models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    description="Privacy-focused personalized local AI tutor API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)
app.add_middleware(RateLimitMiddleware, requests_per_minute=settings.RATE_LIMIT_PER_MINUTE)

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
    llm_health = await get_llm_provider().health_check()
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "database": engine.dialect.name,
        "ollama_available": llm_health.available,
        "active_model": llm_health.active_model,
    }
