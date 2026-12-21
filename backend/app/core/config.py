from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized application configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Padhle-Beta"
    ENVIRONMENT: str = "development"
    DEBUG: bool = False
    SECRET_KEY: str = "dev-only-change-in-production-padhle-beta-secret-key-32bytes"
    # Short-lived bearer token held only in browser memory; renewed via the refresh cookie.
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    # Multi-tab race tolerance: an just-rotated refresh token is still honoured this long.
    REFRESH_REUSE_GRACE_SECONDS: int = 30
    ALGORITHM: str = "HS256"

    DATABASE_URL: str = "sqlite:///./data/padhle_beta.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    UPLOAD_DIR: str = "./data/uploads"
    CHROMA_DIR: str = "./data/chroma"
    MAX_UPLOAD_SIZE_MB: int = 25
    RATE_LIMIT_PER_MINUTE: int = 120
    AUTH_RATE_LIMIT_PER_MINUTE: int = 10
    # Comma-separated IPs of reverse proxies whose X-Forwarded-For header is trusted.
    TRUSTED_PROXIES: str = ""

    # Ingestion safety caps
    MAX_PDF_PAGES: int = 400
    MAX_OCR_PAGES: int = 40
    MAX_URL_FETCH_BYTES: int = 5 * 1024 * 1024

    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_DEFAULT_MODEL: str = "qwen2.5:3b"
    OLLAMA_FALLBACK_MODELS: str = "qwen2.5:7b,gemma3:4b,llama3.2:3b"
    OLLAMA_TIMEOUT_SECONDS: int = 120
    OLLAMA_NUM_CTX: int = 4096
    OLLAMA_NUM_PREDICT: int = 1024
    OLLAMA_STRUCTURED_NUM_PREDICT: int = 1536
    # Optional comma-separated allowlist of models users may select. Empty = any installed model.
    ALLOWED_MODELS: str = ""
    # Max concurrent LLM calls issued by a single request (e.g. grading a practice set).
    LLM_REQUEST_CONCURRENCY: int = 2

    EMBEDDING_MODEL: str = "BAAI/bge-small-en-v1.5"
    EMBEDDING_DEVICE: str = "cpu"
    TESSERACT_CMD: str = ""

    # Optional error tracking (Sentry-compatible DSN). Empty = disabled.
    SENTRY_DSN: str = ""
    SENTRY_TRACES_SAMPLE_RATE: float = 0.0

    @property
    def is_development(self) -> bool:
        return self.ENVIRONMENT.lower() in {"development", "dev", "local", "test"}

    @property
    def trusted_proxies_list(self) -> set[str]:
        return {p.strip() for p in self.TRUSTED_PROXIES.split(",") if p.strip()}

    @property
    def allowed_models_list(self) -> list[str]:
        return [m.strip() for m in self.ALLOWED_MODELS.split(",") if m.strip()]

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def fallback_models_list(self) -> list[str]:
        return [m.strip() for m in self.OLLAMA_FALLBACK_MODELS.split(",") if m.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    @model_validator(mode="after")
    def _require_strong_secret_outside_dev(self) -> "Settings":
        if not self.is_development:
            weak = (
                len(self.SECRET_KEY) < 32
                or "change" in self.SECRET_KEY.lower()
                or "dev-only" in self.SECRET_KEY.lower()
            )
            if weak:
                raise ValueError(
                    "SECRET_KEY must be a random secret of at least 32 characters when "
                    f"ENVIRONMENT={self.ENVIRONMENT!r}. Generate one with: "
                    'python -c "import secrets; print(secrets.token_urlsafe(48))"'
                )
        return self


settings = Settings()
