"""
Ingestion API router.

POST /api/v1/ingest — Upload a file, hash it, store it, queue processing.
GET  /api/v1/ingest/{evidence_id} — Check the status of an ingested file.
"""

import hashlib
import logging
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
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
    description="Accepts multiple files, hashes them, stores them locally, "
    "and queues async processing tasks for each.",
)
async def upload_evidence(
    files: list[UploadFile] = File(..., description="The evidence files to ingest"),
    db: AsyncSession = Depends(get_db),
) -> BatchUploadResponse:
    results = []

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

        # ── 5. Persist raw file to local storage ─────────────────────
        evidence_id = uuid.uuid4()
        upload_dir = Path(settings.UPLOAD_DIR) / file_type
        upload_dir.mkdir(parents=True, exist_ok=True)

        safe_filename = f"{evidence_id}_{file.filename}"
        file_path = upload_dir / safe_filename
        file_path.write_bytes(content)

        # ── 6. Create database record ────────────────────────────────
        evidence = EvidenceFile(
            id=evidence_id,
            file_name=file.filename,
            file_type=file_type,
            source_mime_type=mime_type,
            file_hash=file_hash,
            status="PENDING",
            storage_path=str(file_path),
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
