"""
Ingestion API router.

POST /api/v1/ingest — Upload a file, hash it, store it, queue processing.
GET  /api/v1/ingest/{evidence_id} — Check the status of an ingested file.
"""

import hashlib
import logging
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.storage import get_storage_backend
from app.ingestion.models import EvidenceFile
from app.ingestion.schemas import BatchUploadResponse, EvidenceFileOut, UploadResult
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
    db: AsyncSession = Depends(get_db),
) -> BatchUploadResponse:
    results = []
    storage = get_storage_backend()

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

        # ── 3. Duplicate check (warn, don't reject) ─────────────────
        result = await db.execute(
            select(EvidenceFile).where(EvidenceFile.file_hash == file_hash).limit(1)
        )
        if result.scalars().first() is not None:
            logger.warning(
                "Duplicate file detected — hash=%s filename=%s",
                file_hash,
                file.filename,
            )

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
        process_file.delay(str(evidence_id))
        logger.info("Queued process_file task for evidence_id=%s", evidence_id)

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


# ── List all endpoint ───────────────────────────────────────────
@router.get(
    "/",
    response_model=list[EvidenceFileOut],
    summary="List all evidence files",
    description="Retrieve all ingested evidence files, with optional filtering.",
)
async def list_evidence(
    status: str | None = Query(None, description="Filter by status (PENDING, PROCESSING, COMPLETED, FAILED)"),
    file_type: str | None = Query(None, description="Filter by file type (pdf, audio, video, photo, etc.)"),
    db: AsyncSession = Depends(get_db),
) -> list[EvidenceFileOut]:
    query = select(EvidenceFile).order_by(EvidenceFile.uploaded_at.desc())
    if status:
        query = query.where(EvidenceFile.status == status.upper())
    if file_type:
        query = query.where(EvidenceFile.file_type == file_type.lower())
    result = await db.execute(query)
    return [EvidenceFileOut.model_validate(e) for e in result.scalars().all()]


# ── Stats endpoint ─────────────────────────────────────────────
@router.get(
    "/stats",
    summary="Get ingestion statistics",
    description="Returns counts by status and file type.",
)
async def get_stats(
    db: AsyncSession = Depends(get_db),
) -> dict:
    # Count by status
    status_result = await db.execute(
        select(EvidenceFile.status, func.count()).group_by(EvidenceFile.status)
    )
    by_status = {row[0]: row[1] for row in status_result.all()}

    # Count by file type
    type_result = await db.execute(
        select(EvidenceFile.file_type, func.count()).group_by(EvidenceFile.file_type)
    )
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
    active_tasks = [
        {
            "id": str(e.id),
            "file": e.file_name,
            "type": e.file_type,
            "stage": "Processing file...",
            "progress": 50 # Default pseudo-progress since we don't have granular stages yet
        }
        for e in active_result.scalars().all()
    ]
    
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


# ── Status endpoint ──────────────────────────────────────────────
@router.get(
    "/{evidence_id}",
    response_model=EvidenceFileOut,
    summary="Get evidence status",
    description="Retrieve metadata and current processing status for an ingested file.",
)
async def get_evidence_status(
    evidence_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> EvidenceFileOut:
    result = await db.execute(
        select(EvidenceFile).where(EvidenceFile.id == evidence_id)
    )
    evidence = result.scalars().first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence file not found.")
    return EvidenceFileOut.model_validate(evidence)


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

    # 3. Delete from DB
    await db.delete(evidence)
    await db.commit()
    
    from fastapi.responses import Response
    return Response(status_code=204)
