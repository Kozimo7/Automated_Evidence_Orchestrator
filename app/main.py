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
from pydantic import BaseModel

from app.core.compute_settings import (
    build_colab_headers,
    get_compute_settings,
    mask_compute_settings,
    normalize_url,
    resolve_ollama_target,
    save_compute_settings,
    should_use_colab,
)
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

# Short TTL cache + single-flight lock for remote Ollama / Colab probes so multi-tab polling
# never floods ngrok free-tier tunnels or trips transient disconnects during heavy GPU runs.
_REMOTE_PROBE_CACHE: dict[str, tuple[float, object]] = {}
_REMOTE_PROBE_LOCKS: dict[str, object] = {}
_REMOTE_PROBE_TTL_SEC = 15.0


def _clear_remote_probe_cache():
    _REMOTE_PROBE_CACHE.clear()


async def _fetch_json_with_retry(
    url: str,
    headers: dict[str, str],
    timeout: float = 6.0,
    cache_key: str | None = None,
) -> tuple[int, dict | None, str | None]:
    """GET JSON with a short TTL cache, single-flight deduplication, and 1 retry on disconnect."""
    import asyncio
    import httpx

    now = time.time()
    if cache_key and cache_key in _REMOTE_PROBE_CACHE:
        ts, cached = _REMOTE_PROBE_CACHE[cache_key]
        if now - ts < _REMOTE_PROBE_TTL_SEC:
            return cached  # type: ignore[return-value]

    lock_key = cache_key or url
    lock = _REMOTE_PROBE_LOCKS.get(lock_key)
    if lock is None:
        lock = asyncio.Lock()
        _REMOTE_PROBE_LOCKS[lock_key] = lock

    async with lock:
        # Re-check cache after acquiring lock (deduplicates concurrent multi-tab polls)
        now = time.time()
        if cache_key and cache_key in _REMOTE_PROBE_CACHE:
            ts, cached = _REMOTE_PROBE_CACHE[cache_key]
            if now - ts < _REMOTE_PROBE_TTL_SEC:
                return cached  # type: ignore[return-value]

        last_err: str | None = None
        for attempt in range(2):
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    resp = await client.get(url, headers=headers)
                if resp.status_code == 200:
                    res = (200, resp.json(), None)
                    if cache_key:
                        _REMOTE_PROBE_CACHE[cache_key] = (time.time(), res)
                    return res
                last_err = f"HTTP {resp.status_code}"
                if resp.status_code in (401, 403, 404):
                    break
            except Exception as exc:  # noqa: BLE001
                last_err = str(exc)[:120]
            if attempt == 0:
                await asyncio.sleep(0.5)

        return (0, None, last_err or "Connection failed")

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup / shutdown hooks."""
    logger.info("Evidence Orchestrator v%s starting up.", settings.APP_VERSION)
    # Bootstrap Neo4j constraints and indexes
    try:
        bootstrap_schema()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Neo4j bootstrap skipped (service may not be ready): %s", exc)
    # Sync PostgreSQL investigation assignments onto Neo4j :Document nodes
    try:
        from sqlalchemy import text
        from app.orchestration.graph_db import sync_document_investigations

        async with async_engine.connect() as conn:
            res = await conn.execute(
                text("SELECT id::text, investigation_id::text FROM evidence_files")
            )
            pairs = [(r[0], r[1]) for r in res.all()]
        if pairs:
            updated = sync_document_investigations(pairs)
            logger.info("Synced investigation_id for %d Neo4j document(s).", updated)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Neo4j investigation sync skipped: %s", exc)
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
from app.ingestion.investigations_router import router as investigations_router  # noqa: E402
from app.ingestion.router import router as ingestion_router          # noqa: E402
from app.orchestration.router import router as orchestration_router  # noqa: E402

app.include_router(investigations_router)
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

    # ── Celery Worker (offloaded from event loop + 10s cache) ───
    try:
        import asyncio
        now_ts = time.time()
        cached_celery = _REMOTE_PROBE_CACHE.get("celery_ping")
        if cached_celery and now_ts - cached_celery[0] < 10.0:
            results["Celery Worker"] = cached_celery[1]  # type: ignore[assignment]
        else:
            def _ping_celery():
                from app.worker.celery_app import celery_app
                return celery_app.control.inspect(timeout=1.5).ping()

            ping_response = await asyncio.to_thread(_ping_celery)
            if ping_response:
                worker_names = list(ping_response.keys())
                res_obj = {"status": "healthy", "detail": f"{len(worker_names)} worker(s): {', '.join(worker_names)}"}
                _REMOTE_PROBE_CACHE["celery_ping"] = (time.time(), res_obj)
                results["Celery Worker"] = res_obj
            else:
                results["Celery Worker"] = {"status": "unhealthy", "detail": "No workers responded"}
    except Exception as exc:
        results["Celery Worker"] = {"status": "unhealthy", "detail": str(exc)[:120]}

    # ── Ollama (LLM) & Colab GPU Tunnel (parallel + single-flight cached) ──
    import asyncio
    compute_cfg = get_compute_settings()
    ollama_url, _ollama_model, _embed_model, ollama_headers, use_colab = resolve_ollama_target()

    async def _probe_ollama():
        try:
            code, payload, err = await _fetch_json_with_retry(
                f"{ollama_url}/api/tags",
                headers=ollama_headers,
                timeout=6.0,
                cache_key=f"ollama_tags::{ollama_url}",
            )
            if code == 200 and payload is not None:
                models = [m["name"] for m in payload.get("models", [])]
                if use_colab:
                    mode_label = "Colab GPU"
                elif compute_cfg["compute_mode"] == "colab" and not compute_cfg["colab_url"]:
                    mode_label = "Local fallback (no Colab URL set)"
                else:
                    mode_label = "Local"
                return {"status": "healthy", "detail": f"{mode_label} • {len(models)} model(s) loaded"}
            return {"status": "unhealthy", "detail": err or f"HTTP {code}"}
        except Exception as exc:  # noqa: BLE001
            return {"status": "unhealthy", "detail": str(exc)[:120]}

    async def _probe_colab():
        try:
            if not compute_cfg["colab_url"]:
                return {
                    "status": "healthy" if compute_cfg["compute_mode"] == "local" else "unhealthy",
                    "detail": "Local mode active" if compute_cfg["compute_mode"] == "local" else "No COLAB_URL configured",
                }
            headers = build_colab_headers(compute_cfg["colab_auth_token"])
            code, d, err = await _fetch_json_with_retry(
                f"{compute_cfg['colab_url']}/health",
                headers=headers,
                timeout=6.0,
                cache_key=f"colab_health::{compute_cfg['colab_url']}",
            )
            if code == 200 and d is not None:
                gpu = d.get("gpu", "GPU")
                parser = d.get("document_parser", "whisper-only")
                return {
                    "status": "healthy",
                    "detail": f"{gpu} • Whisper: {d.get('whisper_model', '?')} • {parser}",
                }
            return {"status": "unhealthy", "detail": err or f"HTTP {code}"}
        except Exception as exc:  # noqa: BLE001
            return {"status": "unhealthy", "detail": str(exc)[:120]}

    ollama_res, colab_res = await asyncio.gather(_probe_ollama(), _probe_colab())
    results["Ollama"] = ollama_res
    results["Colab GPU"] = colab_res

    # ── Storage Backend ─────────────────────────────────────────
    try:
        import os
        if settings.STORAGE_BACKEND.lower() == "local":
            os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
            results["Storage"] = {"status": "healthy", "detail": f"Local ({settings.UPLOAD_DIR})"}
        else:
            results["Storage"] = {"status": "healthy", "detail": f"S3 ({settings.S3_BUCKET_NAME})"}
    except Exception as exc:
        results["Storage"] = {"status": "unhealthy", "detail": str(exc)[:120]}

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
async def system_info(investigation_id: str | None = None):
    """Aggregated system information for the Admin and Overview dashboards."""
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

    # Celery Uptime & Task Count (offloaded + cached 15s)
    try:
        import asyncio
        cached_stats = _REMOTE_PROBE_CACHE.get("celery_stats")
        if cached_stats and time.time() - cached_stats[0] < 15.0:
            uptimes["Celery Worker"], celery_tasks_total = cached_stats[1]  # type: ignore[misc]
        else:
            def _fetch_celery_stats():
                from app.worker.celery_app import celery_app
                return celery_app.control.inspect(timeout=1.5).stats()

            stats = await asyncio.to_thread(_fetch_celery_stats)
            if stats:
                max_uptime = 0
                for worker_stats in stats.values():
                    worker_uptime = worker_stats.get("uptime", 0)
                    if worker_uptime > max_uptime:
                        max_uptime = worker_uptime
                    celery_tasks_total += sum(worker_stats.get("total", {}).values())
                uptimes["Celery Worker"] = max_uptime
                _REMOTE_PROBE_CACHE["celery_stats"] = (time.time(), (max_uptime, celery_tasks_total))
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
        ollama_url, _ollama_model, _embed_model, ollama_headers, _use_colab = resolve_ollama_target()
        code, payload, _err = await _fetch_json_with_retry(
            f"{ollama_url}/api/tags",
            headers=ollama_headers,
            timeout=10.0,
            cache_key=f"ollama_tags::{ollama_url}",
        )
        if code == 200 and payload is not None:
            models = payload.get("models", [])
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
        from app.orchestration.extractor import JUNK_ENTITY_NAMES
        from app.orchestration.graph_db import get_session as get_neo4j_session
        junk_names = list(JUNK_ENTITY_NAMES)

        def _fetch_graph_summary() -> dict:
            with get_neo4j_session() as session:
                inv_clean = (investigation_id or "").strip()
                if inv_clean and inv_clean.lower() != "all":
                    if inv_clean.lower() == "unassigned":
                        doc_where = "d.investigation_id IS NULL"
                        params: dict = {"junk_names": junk_names}
                    else:
                        doc_where = "d.investigation_id = $inv_id"
                        params = {"inv_id": inv_clean, "junk_names": junk_names}
                else:
                    doc_where = "true"
                    params = {"junk_names": junk_names}

                res = session.run(
                    f"""
                    MATCH (d:Document) WHERE {doc_where}
                    WITH collect(DISTINCT d) AS docs
                    OPTIONAL MATCH (d1:Document)-[dr]->() WHERE d1 IN docs
                    WITH docs, count(DISTINCT dr) AS doc_edges
                    OPTIONAL MATCH (d2:Document)-[:HAS_CHUNK]->(ch:Chunk) WHERE d2 IN docs
                    WITH docs, doc_edges, count(DISTINCT ch) AS chunks
                    OPTIONAL MATCH (d3:Document)-[:MENTIONS]->(e:Entity)
                      WHERE d3 IN docs
                        AND e.name IS NOT NULL
                        AND size(trim(e.name)) >= 2
                        AND NOT toLower(trim(e.name)) IN $junk_names
                    WITH docs, doc_edges, chunks, count(DISTINCT e) AS entities
                    OPTIONAL MATCH (d4:Document)-[:SUPPORTS|CONTRADICTS]->(c:Claim) WHERE d4 IN docs
                    WITH docs, doc_edges, chunks, entities, count(DISTINCT c) AS claims
                    OPTIONAL MATCH ()-[r:RELATED_TO]->() WHERE r.source_doc_id IN [d IN docs | d.id]
                    WITH size(docs) AS documents, chunks, entities, claims, doc_edges, count(DISTINCT r) AS rel_edges
                    RETURN documents, chunks, entities, claims, (doc_edges + rel_edges) AS total_edges
                    """,
                    **params,
                )
                rec = res.single()
                by_label = {}
                if rec:
                    if rec["documents"]: by_label["Document"] = rec["documents"]
                    if rec["entities"]: by_label["Entity"] = rec["entities"]
                    if rec["claims"]: by_label["Claim"] = rec["claims"]
                    if rec["chunks"]: by_label["Chunk"] = rec["chunks"]
                edge_count = int(rec["total_edges"] or 0) if rec else 0
                return {
                    "total_nodes": sum(by_label.values()),
                    "total_edges": edge_count,
                    "by_label": by_label,
                }

        info["graph"] = await asyncio.to_thread(_fetch_graph_summary)
    except Exception as exc:
        info["graph"] = {"error": str(exc)[:120]}

    return info


# ── Compute Mode (Local CPU vs Colab GPU) ────────────────────────────────────

class ComputeSettingsUpdate(BaseModel):
    compute_mode: str | None = None
    colab_url: str | None = None
    colab_auth_token: str | None = None
    colab_ollama_model: str | None = None
    fallback_to_local: bool | None = None
    clear_auth_token: bool = False


class ComputeTestRequest(BaseModel):
    colab_url: str | None = None
    colab_auth_token: str | None = None


@app.get("/api/v1/admin/compute-settings", tags=["System"])
async def get_admin_compute_settings():
    """Return dynamic compute settings (auth token is masked)."""
    return mask_compute_settings(get_compute_settings())


def _validate_http_url(url: str) -> bool:
    """Return True when url is a valid http:// or https:// URL with a hostname."""
    from urllib.parse import urlparse

    parsed = urlparse(url)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


@app.put("/api/v1/admin/compute-settings", tags=["System"])
async def update_admin_compute_settings(payload: ComputeSettingsUpdate):
    """Save dynamic compute settings to Redis (takes effect immediately, no restart)."""
    if payload.colab_url is not None:
        cleaned_url = normalize_url(payload.colab_url)
        if cleaned_url and not _validate_http_url(cleaned_url):
            from fastapi import HTTPException

            raise HTTPException(
                status_code=422,
                detail="colab_url must be a valid http:// or https:// URL.",
            )
    updated = save_compute_settings(payload.model_dump(exclude_unset=True))
    _clear_remote_probe_cache()
    return mask_compute_settings(updated)


@app.post("/api/v1/admin/compute-settings/test", tags=["System"])
async def test_colab_connection(payload: ComputeTestRequest | None = None):
    """Test connectivity to the unified Colab GPU tunnel (/health and /api/tags)."""
    import httpx

    stored = get_compute_settings()
    url = normalize_url(payload.colab_url if payload and payload.colab_url is not None else stored["colab_url"])
    if not url:
        return {"ok": False, "error": "Colab Tunnel URL is empty."}
    if not _validate_http_url(url):
        return {"ok": False, "error": "Colab Tunnel URL must be a valid http:// or https:// URL."}

    # Only reuse the stored auth token when testing the already-saved URL (prevent token exfiltration)
    if payload and payload.colab_auth_token:
        token = payload.colab_auth_token.strip()
    elif url == stored["colab_url"]:
        token = stored["colab_auth_token"]
    else:
        token = ""

    headers = build_colab_headers(token)
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            health_resp = await client.get(f"{url}/health", headers=headers)
            if health_resp.status_code == 401:
                return {"ok": False, "error": "Unauthorized (401) — check your Auth Token."}
            health_resp.raise_for_status()
            health_data = health_resp.json()

            ollama_models: list[str] = []
            try:
                tags_resp = await client.get(f"{url}/api/tags", headers=headers)
                if tags_resp.status_code == 200:
                    ollama_models = [m.get("name", "") for m in tags_resp.json().get("models", []) if m.get("name")]
            except Exception:
                pass

            return {
                "ok": True,
                "url": url,
                "gpu": health_data.get("gpu", "unknown"),
                "whisper_model": health_data.get("whisper_model", "unknown"),
                "ollama_status": health_data.get("ollama", "unknown"),
                "ollama_models": ollama_models,
            }
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)[:200]}
