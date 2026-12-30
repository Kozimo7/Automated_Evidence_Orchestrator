"""
Application settings loaded from environment variables / .env file.

All settings are configurable — when migrating to AWS, simply swap
the environment variables (e.g. point DATABASE_URL at an RDS instance).
"""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralised configuration for the Evidence Orchestrator."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────
    APP_NAME: str = "Automated Evidence Orchestrator"
    APP_VERSION: str = "0.2.0"

    # ── Database (PostgreSQL) ────────────────────────────────────
    DATABASE_URL: str = "postgresql+asyncpg://evidence_user:evidence_pass@localhost:5432/evidence_db"

    # ── Redis ────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"

    # ── File Storage ─────────────────────────────────────────────
    UPLOAD_DIR: str = "./storage/uploads"
    PROCESSED_DIR: str = "./storage/processed"

    # ── Upload Limits ────────────────────────────────────────────
    MAX_UPLOAD_SIZE_MB: int = 500

    # ── Whisper (Audio/Video Transcription) ──────────────────────
    WHISPER_MODEL: str = "base"
    WHISPER_DEVICE: str = "cpu"
    WHISPER_COMPUTE_TYPE: str = "int8"

    # ── OCR ──────────────────────────────────────────────────────
    OCR_LANGUAGES: str = "eng"

    # ── Storage Backend ──────────────────────────────────────────
    STORAGE_BACKEND: str = "local"  # "local" or "s3"

    # ── AWS / S3 ─────────────────────────────────────────────────
    AWS_ACCESS_KEY_ID: str | None = None
    AWS_SECRET_ACCESS_KEY: str | None = None
    AWS_REGION: str = "eu-north-1"
    S3_BUCKET_NAME: str = "evidence-orchestrator"

    # ── Neo4j (Knowledge Graph) ───────────────────────────────────
    NEO4J_URI: str = "bolt://localhost:7687"
    NEO4J_USER: str = "neo4j"
    NEO4J_PASSWORD: str = "evidence_pass"
    NEO4J_DATABASE: str = "neo4j"

    # ── Ollama (Local LLM) ────────────────────────────────────────
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "mistral"
    OLLAMA_EMBEDDING_MODEL: str = "embeddinggemma-2"
    
    # ── Extraction Limits ─────────────────────────────────────────
    MAX_EXTRACT_ENTITIES: int = 15
    MAX_EXTRACT_CLAIMS: int = 15

    # ── Vector Search ─────────────────────────────────────────────
    VECTOR_INDEX_DIMENSION: int = 768   # embeddinggemma-2 / nomic-embed-text output dim

    # ── Compute Mode (Colab GPU by default, auto-fallback to local) ──
    COMPUTE_MODE: str = "colab"                 # "colab" or "local"
    COLAB_URL: str = ""                         # e.g. https://xxxx.trycloudflare.com
    COLAB_AUTH_TOKEN: str = ""                  # Bearer token printed by Colab notebook
    COLAB_OLLAMA_MODEL: str = "gemma4:26b"      # MoE LLM pulled on Colab L4/A100
    COLAB_FALLBACK_TO_LOCAL: bool = True        # Fall back to local CPU/Ollama if unreachable

    @property
    def database_url_sync(self) -> str:
        """Derive a synchronous DB URL for Celery workers."""
        return self.DATABASE_URL.replace("+asyncpg", "+psycopg")

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance (singleton)."""
    return Settings()
