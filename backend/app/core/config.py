from pathlib import Path

from pydantic import field_validator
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
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    ALGORITHM: str = "HS256"

    DATABASE_URL: str = "sqlite:///./data/padhle_beta.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    UPLOAD_DIR: str = "./data/uploads"
    CHROMA_DIR: str = "./data/chroma"
    MAX_UPLOAD_SIZE_MB: int = 25
    RATE_LIMIT_PER_MINUTE: int = 120

    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_DEFAULT_MODEL: str = "qwen2.5:3b"
    OLLAMA_FALLBACK_MODELS: str = "qwen2.5:7b,gemma3:4b,llama3.2:3b"
    OLLAMA_TIMEOUT_SECONDS: int = 120
    OLLAMA_NUM_CTX: int = 4096

    EMBEDDING_MODEL: str = "BAAI/bge-small-en-v1.5"
    EMBEDDING_DEVICE: str = "cpu"
    TESSERACT_CMD: str = ""

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def fallback_models_list(self) -> list[str]:
        return [m.strip() for m in self.OLLAMA_FALLBACK_MODELS.split(",") if m.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    @field_validator("UPLOAD_DIR", "CHROMA_DIR")
    @classmethod
    def ensure_dir_str(cls, v: str) -> str:
        Path(v).mkdir(parents=True, exist_ok=True)
        return v


settings = Settings()
