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
import time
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


_startup_time = time.time()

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


@app.get("/health/services", tags=["System"])
async def service_health():
    """Check the health of every backing service individually."""
    results = {}

    # ── FastAPI (always healthy if we reach this handler) ────────
    results["FastAPI"] = {"status": "healthy", "detail": f"v{settings.APP_VERSION}"}

    # ── PostgreSQL ──────────────────────────────────────────────
    try:
        from sqlalchemy import text
        async with async_engine.connect() as conn:
            row = await conn.execute(text("SELECT 1"))
            row.close()
        results["PostgreSQL"] = {"status": "healthy", "detail": "Connection OK"}
    except Exception as exc:
        results["PostgreSQL"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    # ── Redis ───────────────────────────────────────────────────
    try:
        import redis
        r = redis.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=3)
        pong = r.ping()
        r.close()
        results["Redis"] = {"status": "healthy" if pong else "unhealthy", "detail": "PONG" if pong else "No response"}
    except Exception as exc:
        results["Redis"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    # ── Neo4j ───────────────────────────────────────────────────
    try:
        from app.orchestration.graph_db import get_driver
        driver = get_driver()
        driver.verify_connectivity()
        results["Neo4j"] = {"status": "healthy", "detail": "Connection OK"}
    except Exception as exc:
        results["Neo4j"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    # ── Celery Worker ───────────────────────────────────────────
    try:
        from app.worker.celery_app import celery_app
        inspect = celery_app.control.inspect(timeout=3)
        ping_response = inspect.ping()
        if ping_response:
            worker_names = list(ping_response.keys())
            results["Celery Worker"] = {"status": "healthy", "detail": f"{len(worker_names)} worker(s): {', '.join(worker_names)}"}
        else:
            results["Celery Worker"] = {"status": "unhealthy", "detail": "No workers responded"}
    except Exception as exc:
        results["Celery Worker"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    # ── Ollama (LLM) ───────────────────────────────────────────
    try:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{settings.OLLAMA_BASE_URL}/api/tags")
            if resp.status_code == 200:
                models = [m["name"] for m in resp.json().get("models", [])]
                results["Ollama"] = {"status": "healthy", "detail": f"{len(models)} model(s) loaded"}
            else:
                results["Ollama"] = {"status": "unhealthy", "detail": f"HTTP {resp.status_code}"}
    except Exception as exc:
        results["Ollama"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    return {"services": results}


@app.get("/system/settings", tags=["System"])
async def system_settings():
    """Return the current system configuration (non-secret values)."""
    return {
        "storage_backend": settings.STORAGE_BACKEND,
        "upload_dir": settings.UPLOAD_DIR,
        "processed_dir": settings.PROCESSED_DIR,
        "max_upload_size_mb": settings.MAX_UPLOAD_SIZE_MB,
        "whisper_model": settings.WHISPER_MODEL,
        "whisper_device": settings.WHISPER_DEVICE,
        "whisper_compute_type": settings.WHISPER_COMPUTE_TYPE,
        "ocr_languages": settings.OCR_LANGUAGES,
        "ollama_model": settings.OLLAMA_MODEL,
        "ollama_embedding_model": settings.OLLAMA_EMBEDDING_MODEL,
        "neo4j_uri": settings.NEO4J_URI,
        "neo4j_database": settings.NEO4J_DATABASE,
        "max_extract_entities": settings.MAX_EXTRACT_ENTITIES,
        "max_extract_claims": settings.MAX_EXTRACT_CLAIMS,
        "vector_index_dimension": settings.VECTOR_INDEX_DIMENSION,
        "aws_region": settings.AWS_REGION,
        "s3_bucket_name": settings.S3_BUCKET_NAME,
    }


@app.get("/system/info", tags=["System"])
async def system_info():
    """Aggregated system information for the Admin dashboard."""
    import os
    from datetime import datetime, timezone

    info = {}

    # ── 1. Uptimes & Celery Tasks ───────────────────────────────
    def format_uptime(sec):
        if sec is None: return "Unknown"
        d, r = divmod(int(sec), 86400)
        h, r = divmod(r, 3600)
        m, s = divmod(r, 60)
        parts = []
        if d: parts.append(f"{d}d")
        if h: parts.append(f"{h}h")
        parts.append(f"{m}m {s}s")
        return " ".join(parts)

    uptimes = {}
    uptimes["FastAPI"] = time.time() - _startup_time
    
    celery_tasks_total = 0

    # Postgres Uptime
    try:
        from sqlalchemy import text
        async with async_engine.connect() as conn:
            res = await conn.execute(text("SELECT extract(epoch from current_timestamp - pg_postmaster_start_time())"))
            uptimes["PostgreSQL"] = res.scalar()
    except:
        uptimes["PostgreSQL"] = None

    # Redis Uptime
    try:
        import redis
        r = redis.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2)
        r_info = r.info('server')
        uptimes["Redis"] = r_info.get('uptime_in_seconds')
        r.close()
    except:
        uptimes["Redis"] = None

    # Neo4j Uptime
    try:
        from app.orchestration.graph_db import get_driver
        driver = get_driver()
        with driver.session() as session:
            # Query JMX for JVM uptime
            res = session.run("CALL dbms.queryJmx('java.lang:type=Runtime') YIELD attributes RETURN attributes.Uptime AS uptime")
            uptimes["Neo4j"] = res.single()['uptime'] / 1000.0
    except:
        uptimes["Neo4j"] = None

    # Celery Uptime & Task Count
    try:
        from app.worker.celery_app import celery_app
        inspect = celery_app.control.inspect(timeout=2)
        stats = inspect.stats()
        if stats:
            max_uptime = 0
            for worker_stats in stats.values():
                worker_uptime = worker_stats.get("uptime", 0)
                if worker_uptime > max_uptime:
                    max_uptime = worker_uptime
                celery_tasks_total += sum(worker_stats.get("total", {}).values())
            uptimes["Celery Worker"] = max_uptime
        else:
            uptimes["Celery Worker"] = None
    except:
        uptimes["Celery Worker"] = None

    info["uptimes"] = {k: format_uptime(v) for k, v in uptimes.items()}
    info["celery_tasks_total"] = celery_tasks_total

    # ── 2. Ingestion Stats (from Postgres) ──────────────────────
    try:
        from sqlalchemy import text
        async with async_engine.connect() as conn:
            row = await conn.execute(text(
                "SELECT "
                "  COUNT(*) AS total, "
                "  COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed, "
                "  COUNT(*) FILTER (WHERE status = 'PROCESSING') AS processing, "
                "  COUNT(*) FILTER (WHERE status = 'PENDING') AS pending, "
                "  COUNT(*) FILTER (WHERE status = 'FAILED') AS failed "
                "FROM evidence_files"
            ))
            r = row.mappings().first()
            info["ingestion"] = dict(r) if r else {}
    except Exception as exc:
        info["ingestion"] = {"error": str(exc)[:120]}

    # ── 3. Storage Usage ────────────────────────────────────────
    try:
        total_bytes = 0
        for root, _dirs, files in os.walk(settings.UPLOAD_DIR):
            for f in files:
                total_bytes += os.path.getsize(os.path.join(root, f))
        for root, _dirs, files in os.walk(settings.PROCESSED_DIR):
            for f in files:
                total_bytes += os.path.getsize(os.path.join(root, f))

        if total_bytes < 1024:
            formatted = f"{total_bytes} B"
        elif total_bytes < 1024 ** 2:
            formatted = f"{total_bytes / 1024:.1f} KB"
        elif total_bytes < 1024 ** 3:
            formatted = f"{total_bytes / (1024 ** 2):.1f} MB"
        else:
            formatted = f"{total_bytes / (1024 ** 3):.2f} GB"

        info["storage"] = {"bytes": total_bytes, "formatted": formatted}
    except Exception as exc:
        info["storage"] = {"error": str(exc)[:120]}

    # ── 4. Ollama Models ────────────────────────────────────────
    try:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{settings.OLLAMA_BASE_URL}/api/tags")
            if resp.status_code == 200:
                models = resp.json().get("models", [])
                info["ollama_models"] = [
                    {
                        "name": m.get("name", "unknown"),
                        "size": m.get("size", 0),
                        "size_formatted": f"{m.get('size', 0) / (1024**3):.1f} GB" if m.get("size") else "unknown",
                        "parameter_size": m.get("details", {}).get("parameter_size", "unknown"),
                        "quantization": m.get("details", {}).get("quantization_level", "unknown"),
                    }
                    for m in models
                ]
            else:
                info["ollama_models"] = []
    except Exception:
        info["ollama_models"] = []

    # ── 5. Neo4j Graph Summary ──────────────────────────────────
    try:
        from app.orchestration.graph_db import get_session as get_neo4j_session
        with get_neo4j_session() as session:
            result = session.run(
                "MATCH (n) "
                "RETURN labels(n)[0] AS label, count(n) AS cnt "
                "ORDER BY cnt DESC"
            )
            node_counts = {record["label"]: record["cnt"] for record in result}

            edge_result = session.run("MATCH ()-[r]->() RETURN count(r) AS cnt")
            edge_count = edge_result.single()["cnt"]

            info["graph"] = {
                "total_nodes": sum(node_counts.values()),
                "total_edges": edge_count,
                "by_label": node_counts,
            }
    except Exception as exc:
        info["graph"] = {"error": str(exc)[:120]}

    return info
