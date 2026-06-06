"""
Automated Evidence Orchestrator — FastAPI Application
=====================================================

Entry point for the web API.  Currently mounts only the **Ingestion**
module router.  Future modules (Extraction, Orchestration, Verification)
will be added as additional routers.

Run locally:
    uvicorn app.main:app --reload

Run via Docker:
    docker-compose up --build
"""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.database import async_engine
from app.orchestration.graph_db import bootstrap_schema, close_driver

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s — %(message)s",
)
logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup / shutdown hooks."""
    logger.info("Evidence Orchestrator v%s starting up.", settings.APP_VERSION)
    # Bootstrap Neo4j constraints and indexes
    try:
        bootstrap_schema()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Neo4j bootstrap skipped (service may not be ready): %s", exc)
    yield
    await async_engine.dispose()
    close_driver()
    logger.info("Evidence Orchestrator shut down.")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "Automated Evidence Orchestrator for investigative journalism. "
        "This API handles evidence ingestion, normalisation, knowledge extraction, "
        "orchestration, and human-in-the-loop verification."
    ),
    lifespan=lifespan,
)

# ── CORS — allow the React frontend to talk to the API ──────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",   # Vite dev server
        "http://localhost:3000",   # alternative dev port
        "http://localhost:4173",   # Vite preview
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Mount module routers ───────────────────────────────────────────
# Lazy import to avoid circular deps and heavy AI-lib loading in the API process
from app.ingestion.router import router as ingestion_router          # noqa: E402
from app.orchestration.router import router as orchestration_router  # noqa: E402

app.include_router(ingestion_router)
app.include_router(orchestration_router)
# Future:
# app.include_router(verification_router)


@app.get("/health", tags=["System"])
async def health_check():
    """Quick health probe for the API."""
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
    }
