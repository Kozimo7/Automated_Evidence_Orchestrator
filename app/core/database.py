"""
Database engine and session factories.

Provides:
    - Async engine + session for FastAPI request handlers
    - Sync engine + session for Celery background workers
    - Declarative Base for all ORM models
"""

from collections.abc import AsyncGenerator

from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings

settings = get_settings()

# ── Async (FastAPI) ──────────────────────────────────────────────
async_engine = create_async_engine(settings.DATABASE_URL, echo=False)
AsyncSessionLocal = async_sessionmaker(
    async_engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

# ── Sync (Celery workers) ───────────────────────────────────────
sync_engine = create_engine(settings.database_url_sync, echo=False)
SyncSessionLocal = sessionmaker(sync_engine)


# ── Declarative Base ─────────────────────────────────────────────
class Base(DeclarativeBase):
    """Shared base class for all ORM models across every module."""
    pass


# ── FastAPI dependency ───────────────────────────────────────────
async def get_db() -> AsyncGenerator[AsyncSession]:
    """Yield an async session, auto-closing when the request finishes."""
    async with AsyncSessionLocal() as session:
        yield session
