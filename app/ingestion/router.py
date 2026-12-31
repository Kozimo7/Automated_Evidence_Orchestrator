"""
Ingestion API router.

POST /api/v1/ingest — Upload a file, hash it, store it, queue processing.
GET  /api/v1/ingest/{evidence_id} — Check the status of an ingested file.
"""

import asyncio
import hashlib
import logging
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.storage import get_storage_backend
from app.ingestion.models import EvidenceFile, Investigation
from app.ingestion.schemas import (
    BatchUploadResponse,
    EvidenceFileOut,
    MoveInvestigationRequest,
    UploadResult,
)
from app.ingestion.tasks import process_file

logger = logging.getLogger(__name__)
settings = get_settings()

router = APIRouter(prefix="/api/v1/ingest", tags=["Ingestion"])

# ── MIME → file_type category mapping ────────────────────────────
_MIME_CATEGORY: dict[str, str] = {
    "application/pdf": "pdf",
    "image/jpeg": "photo",
    "image/png": "photo",
    "image/tiff": "photo",
    "image/webp": "photo",
    "audio/mpeg": "audio",
    "audio/wav": "audio",
    "audio/ogg": "audio",
    "video/mp4": "video",
    "video/mpeg": "video",
    "video/webm": "video",
    "video/x-matroska": "video",
    "text/plain": "text",
    "text/csv": "spreadsheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "spreadsheet",
    "message/rfc822": "email",
}


def _classify(mime_type: str) -> str:
    """Map a MIME type to a human-readable file category."""
    return _MIME_CATEGORY.get(mime_type, "unknown")


# ── Upload endpoint ──────────────────────────────────────────────
@router.post(
    "/",
    response_model=BatchUploadResponse,
    status_code=202,
    summary="Batch upload evidence files",
    description="Accepts multiple files, hashes them, stores them via the "
    "configured storage backend, and queues async processing tasks.",
)
async def upload_evidence(
    files: list[UploadFile] = File(..., description="The evidence files to ingest"),
    investigation_id: str | None = Form(None, description="Optional target investigation UUID"),
    db: AsyncSession = Depends(get_db),
) -> BatchUploadResponse:
    results = []
    storage = get_storage_backend()

    target_inv_uuid: uuid.UUID | None = None
    if investigation_id and investigation_id.strip() and investigation_id.strip().lower() not in ("all", "unassigned", "null", "none"):
        try:
            target_inv_uuid = uuid.UUID(investigation_id.strip())
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid investigation_id UUID.")
        inv_check = await db.execute(select(Investigation).where(Investigation.id == target_inv_uuid))
        if inv_check.scalars().first() is None:
            raise HTTPException(status_code=404, detail="Target investigation not found.")

    for file in files:
        # ── 1. Read & enforce size limit ─────────────────────────────
        content = await file.read()
        if len(content) > settings.max_upload_bytes:
            results.append(UploadResult(
                evidence_id=uuid.uuid4(),  # dummy ID for error
                file_name=file.filename,
                file_hash="",
                status="FAILED",
                message=f"File exceeds the maximum upload size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
            ))
            continue

        # ── 2. SHA-256 hash ──────────────────────────────────────────
        file_hash = hashlib.sha256(content).hexdigest()

        # ── 3. Duplicate check (reject) ─────────────────
        result = await db.execute(
            select(EvidenceFile).where(EvidenceFile.file_hash == file_hash).limit(1)
        )
        if result.scalars().first() is not None:
            logger.warning(
                "Duplicate file rejected — hash=%s filename=%s",
                file_hash,
                file.filename,
            )
            results.append(UploadResult(
                evidence_id=uuid.uuid4(),  # dummy ID for error
                file_name=file.filename,
                file_hash=file_hash,
                status="FAILED",
                message="File already exists (duplicate hash detected).",
            ))
            continue

        # ── 4. Classify ──────────────────────────────────────────────
        mime_type = file.content_type or "application/octet-stream"
        file_type = _classify(mime_type)

        # ── 5. Persist raw file to storage backend ───────────────────
        evidence_id = uuid.uuid4()
        safe_filename = f"{evidence_id}_{file.filename}"
        storage_key = f"originals/{file_type}/{safe_filename}"
        storage.upload(content, storage_key)

        # ── 6. Create database record ────────────────────────────────
        evidence = EvidenceFile(
            id=evidence_id,
            investigation_id=target_inv_uuid,
            file_name=file.filename,
            file_type=file_type,
            source_mime_type=mime_type,
            file_hash=file_hash,
            status="PENDING",
            storage_path=storage_key,
        )
        db.add(evidence)
        await db.commit()

        # ── 7. Dispatch async processing task ────────────────────────
        process_file.apply_async(args=[str(evidence_id)], task_id=f"process_{evidence_id}", priority=0)
        logger.info("Queued process_file task for evidence_id=%s with priority=0", evidence_id)

        results.append(UploadResult(
            evidence_id=evidence_id,
            file_name=file.filename,
            file_hash=file_hash,
            status="PENDING",
            message="Queued for processing",
        ))

    return BatchUploadResponse(
        results=results,
        summary_message=f"Successfully queued {len([r for r in results if r.status == 'PENDING'])} out of {len(files)} files.",
    )


def _resolve_file_progress(e: EvidenceFile, celery_app) -> dict:
    """Compute live stage, 0-100 progress, and error string for a single evidence record."""
    from celery.result import AsyncResult

    if e.status == "COMPLETED":
        return {"progress": 100, "stage": "Completed", "error": None}
    if e.status == "PENDING":
        return {"progress": 0, "stage": "Queued for processing...", "error": None}

    eid = str(e.id)
    graph_res = AsyncResult(f"graph_{eid}", app=celery_app)
    process_res = AsyncResult(f"process_{eid}", app=celery_app)

    if e.status == "FAILED":
        err = None
        for res in (graph_res, process_res):
            if res.state == "FAILURE" and res.info:
                err = str(res.info)[:240]
                break
        return {"progress": 0, "stage": "Failed", "error": err or "Processing failed (see worker logs)"}

    step = "Processing file..."
    progress = 5
    if graph_res.state == "PROGRESS":
        info = graph_res.info or {}
        step = info.get("step", "Analyzing Knowledge Graph...")
        progress = 50 + int(info.get("progress", 0) * 0.5)
    elif process_res.state == "PROGRESS":
        info = process_res.info or {}
        step = info.get("step", "Ingesting document...")
        progress = int(info.get("progress", 10) * 0.5)
    elif graph_res.state == "PENDING" and process_res.state == "SUCCESS":
        step = "Queued for Graph Extraction..."
        progress = 50
    elif graph_res.state in ("STARTED", "PENDING") and e.normalised_json:
        step = "Starting Graph Extraction..."
        progress = 50
    elif graph_res.state == "SUCCESS":
        step = "Finalizing..."
        progress = 100

    return {"progress": min(max(progress, 0), 100), "stage": step, "error": None}


def _to_evidence_out(
    e: EvidenceFile,
    celery_app,
    inv_names: dict[uuid.UUID, str] | None = None,
    graph_counts: dict[str, dict[str, int]] | None = None,
) -> EvidenceFileOut:
    out = EvidenceFileOut.model_validate(e)
    prog = _resolve_file_progress(e, celery_app)
    out.progress = prog["progress"]
    out.stage = prog["stage"]
    out.error = prog["error"]
    if inv_names and e.investigation_id:
        out.investigation_name = inv_names.get(e.investigation_id)
    if graph_counts and str(e.id) in graph_counts:
        out.entity_count = graph_counts[str(e.id)].get("entities", 0)
        out.claim_count = graph_counts[str(e.id)].get("claims", 0)
    return out


def _apply_investigation_filter(query, investigation_id: str | None):
    if not investigation_id or investigation_id.strip().lower() == "all":
        return query
    cleaned = investigation_id.strip().lower()
    if cleaned == "unassigned":
        return query.where(EvidenceFile.investigation_id.is_(None))
    try:
        inv_uuid = uuid.UUID(cleaned)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid investigation_id UUID.")
    return query.where(EvidenceFile.investigation_id == inv_uuid)


# ── List all endpoint ───────────────────────────────────────────
@router.get(
    "/",
    response_model=list[EvidenceFileOut],
    summary="List all evidence files",
    description="Retrieve all ingested evidence files, with live per-file progress, Neo4j counts, and optional filtering.",
)
async def list_evidence(
    status: str | None = Query(None, description="Filter by status (PENDING, PROCESSING, COMPLETED, FAILED)"),
    file_type: str | None = Query(None, description="Filter by file type (pdf, audio, video, photo, etc.)"),
    investigation_id: str | None = Query(None, description="Filter by investigation UUID or 'unassigned'"),
    db: AsyncSession = Depends(get_db),
) -> list[EvidenceFileOut]:
    from app.worker.celery_app import celery_app

    query = select(EvidenceFile).order_by(EvidenceFile.uploaded_at.desc())
    query = _apply_investigation_filter(query, investigation_id)
    if status:
        query = query.where(EvidenceFile.status == status.upper())
    if file_type:
        query = query.where(EvidenceFile.file_type == file_type.lower())
    result = await db.execute(query)
    files = result.scalars().all()

    inv_result = await db.execute(select(Investigation.id, Investigation.name))
    inv_names = {row[0]: row[1] for row in inv_result.all()}

    graph_counts: dict[str, dict[str, int]] = {}
    completed_ids = [str(f.id) for f in files if f.status == "COMPLETED"]
    if completed_ids:
        try:
            from app.orchestration.graph_db import get_document_graph_counts
            graph_counts = await asyncio.to_thread(get_document_graph_counts, completed_ids)
        except Exception as exc:  # noqa: BLE001
            logger.debug("Skipping Neo4j counts on list_evidence: %s", exc)

    return [_to_evidence_out(e, celery_app, inv_names, graph_counts) for e in files]


# ── Stats endpoint ─────────────────────────────────────────────
@router.get(
    "/stats",
    summary="Get ingestion statistics",
    description="Returns counts by status and file type, optionally scoped to an investigation.",
)
async def get_stats(
    investigation_id: str | None = Query(None, description="Filter by investigation UUID or 'unassigned'"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    # Count by status
    status_q = _apply_investigation_filter(
        select(EvidenceFile.status, func.count()).group_by(EvidenceFile.status),
        investigation_id,
    )
    status_result = await db.execute(status_q)
    by_status = {row[0]: row[1] for row in status_result.all()}

    # Count by file type
    type_q = _apply_investigation_filter(
        select(EvidenceFile.file_type, func.count()).group_by(EvidenceFile.file_type),
        investigation_id,
    )
    type_result = await db.execute(type_q)
    by_type = {row[0]: row[1] for row in type_result.all()}

    total = sum(by_status.values())
    return {"total": total, "by_status": by_status, "by_type": by_type}


# ── Worker Status endpoint ───────────────────────────────────────
@router.get(
    "/worker-status",
    summary="Get real-time worker status",
    description="Returns active tasks, completed count today, and recent logs.",
)
async def get_worker_status(
    db: AsyncSession = Depends(get_db),
) -> dict:
    import datetime
    import os
    
    # 1. Active Tasks (status = PROCESSING)
    active_result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.status == "PROCESSING").order_by(EvidenceFile.uploaded_at.desc())
    )
    from app.worker.celery_app import celery_app

    active_tasks = []
    for e in active_result.scalars().all():
        prog = _resolve_file_progress(e, celery_app)
        active_tasks.append({
            "id": str(e.id),
            "file": e.file_name,
            "type": e.file_type,
            "stage": prog["stage"],
            "progress": prog["progress"],
        })
    
    # 2. Completed Today
    today = datetime.datetime.now(datetime.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    completed_result = await db.execute(
        select(func.count()).where(
            (EvidenceFile.status == "COMPLETED") & (EvidenceFile.uploaded_at >= today)
        )
    )
    completed_today = completed_result.scalar() or 0
    
    # 3. Processed Bytes Today
    # Calculate exactly by parsing the file_size_bytes from the normalised_json for files completed today
    processed_bytes_today = 0
    json_result = await db.execute(
        select(EvidenceFile.normalised_json).where(
            (EvidenceFile.status == "COMPLETED") & (EvidenceFile.uploaded_at >= today)
        )
    )
    import json
    for row in json_result.scalars().all():
        if row:
            try:
                data = json.loads(row)
                processed_bytes_today += data.get("file_size_bytes", 0)
            except Exception:
                pass
    
    # 4. Logs (Read last 50 lines from storage/worker.log)
    logs = []
    log_file = "/app/storage/worker.log"
    if os.path.exists(log_file):
        try:
            with open(log_file, "r", encoding="utf-8") as f:
                # Read all lines and take the last 50
                lines = f.readlines()
                logs = [line.strip() for line in lines[-50:] if line.strip()]
        except Exception as e:
            logs = [f"Failed to read logs: {e}"]
    else:
        logs = ["Waiting for worker logs..."]
        
    return {
        "active_tasks": active_tasks,
        "completed_today": completed_today,
        "processed_bytes_today": processed_bytes_today,
        "logs": logs
    }

@router.post("/worker/logs/clear")
async def clear_worker_logs() -> dict:
    import os
    log_file = "/app/storage/worker.log"
    try:
        if os.path.exists(log_file):
            open(log_file, "w").close()
        return {"status": "cleared"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


# ── Status endpoint ──────────────────────────────────────────────
@router.get(
    "/{evidence_id}",
    response_model=EvidenceFileOut,
    summary="Get evidence status",
    description="Retrieve metadata and live processing status/progress for an ingested file.",
)
async def get_evidence_status(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> EvidenceFileOut:
    from app.worker.celery_app import celery_app

    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")

    inv_names: dict[uuid.UUID, str] = {}
    if evidence.investigation_id:
        inv_res = await db.execute(
            select(Investigation.id, Investigation.name).where(Investigation.id == evidence.investigation_id)
        )
        inv_names = {row[0]: row[1] for row in inv_res.all()}

    graph_counts: dict[str, dict[str, int]] = {}
    if evidence.status == "COMPLETED":
        try:
            from app.orchestration.graph_db import get_document_graph_counts
            graph_counts = await asyncio.to_thread(get_document_graph_counts, [str(evidence.id)])
        except Exception as exc:  # noqa: BLE001
            logger.debug("Skipping Neo4j counts on get_evidence_status: %s", exc)

    return _to_evidence_out(evidence, celery_app, inv_names, graph_counts)


@router.patch(
    "/{evidence_id}/investigation",
    response_model=EvidenceFileOut,
    summary="Move an evidence file to another investigation",
)
async def move_evidence_investigation(
    evidence_id: uuid.UUID,
    payload: MoveInvestigationRequest,
    db: AsyncSession = Depends(get_db),
) -> EvidenceFileOut:
    from app.worker.celery_app import celery_app

    result = await db.execute(select(EvidenceFile).where(EvidenceFile.id == evidence_id))
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")

    inv_names: dict[uuid.UUID, str] = {}
    if payload.investigation_id is not None:
        inv_res = await db.execute(
            select(Investigation).where(Investigation.id == payload.investigation_id)
        )
        inv = inv_res.scalars().first()
        if inv is None:
            raise HTTPException(status_code=404, detail="Target investigation not found.")
        inv_names[inv.id] = inv.name

    evidence.investigation_id = payload.investigation_id
    await db.commit()
    await db.refresh(evidence)

    try:
        from app.orchestration.graph_db import set_document_investigation
        await asyncio.to_thread(
            set_document_investigation,
            str(evidence.id),
            str(payload.investigation_id) if payload.investigation_id else None,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to update Neo4j investigation_id for %s: %s", evidence_id, exc)

    return _to_evidence_out(evidence, celery_app, inv_names)


@router.get(
    "/{evidence_id}/progress",
    summary="Get live progress for a single file",
    description="Returns status, stage, 0-100 progress percentage, and error detail for one file.",
)
async def get_evidence_progress(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.worker.celery_app import celery_app

    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")
    prog = _resolve_file_progress(evidence, celery_app)
    return {
        "id": str(evidence.id),
        "file_name": evidence.file_name,
        "file_type": evidence.file_type,
        "status": evidence.status,
        **prog,
    }


@router.post(
    "/{evidence_id}/retry",
    summary="Retry processing a failed or stuck evidence file",
    description="Resets status and re-enqueues Stage 1 (or Stage 2 if already parsed).",
)
async def retry_evidence(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> dict:
    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")
    if evidence.status in ("PROCESSING", "COMPLETED"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot retry evidence with status '{evidence.status}'. Only FAILED or PENDING files can be retried.",
        )

    eid = str(evidence.id)
    from celery.result import AsyncResult  # noqa: PLC0415
    from app.worker.celery_app import celery_app  # noqa: PLC0415

    for tid in (f"process_{eid}", f"graph_{eid}"):
        try:
            AsyncResult(tid, app=celery_app).forget()
        except Exception:
            pass

    if evidence.normalised_json:
        evidence.status = "PROCESSING"
        await db.commit()
        from app.orchestration.tasks import ingest_to_graph  # noqa: PLC0415
        ingest_to_graph.apply_async(args=[eid], task_id=f"graph_{eid}", priority=9)
        return {"status": "PROCESSING", "stage": "graph", "id": eid}

    evidence.status = "PENDING"
    await db.commit()
    process_file.apply_async(args=[eid], task_id=f"process_{eid}", priority=0)
    return {"status": "PENDING", "stage": "ingest", "id": eid}


# ── Get normalised JSON endpoint ─────────────────────────────
@router.get(
    "/{evidence_id}/json",
    summary="Get processed JSON output",
    description="Returns the Unified Evidence Schema JSON for a processed file.",
)
async def get_evidence_json(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> dict:
    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")
    if evidence.normalised_json is None:
        raise HTTPException(status_code=404, detail="Processing not yet completed.")
    import json
    return json.loads(evidence.normalised_json)


# ── Download original file endpoint ──────────────────────────
@router.get(
    "/{evidence_id}/download",
    summary="Download original evidence file",
    description="Returns the raw bytes of the original uploaded file.",
)
async def download_evidence(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    from fastapi.responses import Response

    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")
    
    storage = get_storage_backend()
    try:
        content = storage.download(evidence.storage_path)
    except Exception as e:
        logger.error("Failed to download file %s: %s", evidence.storage_path, e)
        raise HTTPException(status_code=404, detail="File not found in storage.")
        
    return Response(content=content, media_type=evidence.source_mime_type)


# ── Delete endpoint ──────────────────────────────────────────────
@router.delete(
    "/{evidence_id}",
    summary="Delete evidence",
    description="Deletes the file from storage and the database.",
    status_code=204,
)
async def delete_evidence(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")

    storage = get_storage_backend()
    
    # 1. Delete original file
    if evidence.storage_path:
        storage.delete(evidence.storage_path)
        
    # 2. Delete processed file (if stored as a file in future)
    if evidence.processed_storage_path:
        storage.delete(evidence.processed_storage_path)

    # 3. Delete from Neo4j
    try:
        from app.orchestration.graph_db import delete_document_from_graph
        delete_document_from_graph(str(evidence_id))
    except Exception as e:
        logger.error("Failed to delete document %s from Neo4j: %s", evidence_id, e)

    # 4. Delete from DB
    await db.delete(evidence)
    await db.commit()
    
    from fastapi.responses import Response
    return Response(status_code=204)


# ── Global System Wipe ───────────────────────────────────────────
@router.post(
    "/system/nuke",
    summary="Wipe all evidence data",
    description="Danger! Drops PostgreSQL, Neo4j, Local/S3 Storage, and purges Celery tasks.",
)
async def wipe_system(db: AsyncSession = Depends(get_db)):
    logger.warning("SYSTEM WIPE INITIATED")
    
    # 1. Purge Celery Queue (stops new tasks)
    from app.worker.celery_app import celery_app
    celery_app.control.purge()

    # 2. Delete all from Postgres
    await db.execute(delete(EvidenceFile))
    await db.execute(delete(Investigation))
    await db.commit()

    # 3. Wipe Storage
    storage = get_storage_backend()
    storage.delete_all()

    # 4. Wipe Neo4j
    try:
        from app.orchestration.graph_db import get_session as get_neo4j_session
        with get_neo4j_session() as session:
            session.run("MATCH (n) DETACH DELETE n")
    except Exception as e:
        logger.error("Failed to wipe Neo4j graph: %s", e)

    return {"status": "success", "message": "System entirely wiped."}
