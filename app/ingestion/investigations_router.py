"""
Investigations (Case Projects / Folders) API router.

GET    /api/v1/investigations              — List investigations with file counts
POST   /api/v1/investigations              — Create a new investigation
PATCH  /api/v1/investigations/{id}         — Rename or update description
DELETE /api/v1/investigations/{id}         — Delete (unassign files by default, or cascade)
"""

import asyncio
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.storage import get_storage_backend
from app.ingestion.models import EvidenceFile, Investigation
from app.ingestion.schemas import (
    InvestigationCreate,
    InvestigationOut,
    InvestigationUpdate,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/investigations", tags=["Investigations"])


@router.get(
    "/",
    response_model=list[InvestigationOut],
    summary="List all investigations",
)
async def list_investigations(db: AsyncSession = Depends(get_db)) -> list[InvestigationOut]:
    inv_result = await db.execute(
        select(Investigation).order_by(Investigation.created_at.asc())
    )
    investigations = inv_result.scalars().all()

    count_result = await db.execute(
        select(EvidenceFile.investigation_id, func.count())
        .where(EvidenceFile.investigation_id.is_not(None))
        .group_by(EvidenceFile.investigation_id)
    )
    counts = {row[0]: row[1] for row in count_result.all()}

    out: list[InvestigationOut] = []
    for inv in investigations:
        item = InvestigationOut.model_validate(inv)
        item.file_count = counts.get(inv.id, 0)
        out.append(item)
    return out


@router.post(
    "/",
    response_model=InvestigationOut,
    status_code=201,
    summary="Create a new investigation",
)
async def create_investigation(
    payload: InvestigationCreate,
    db: AsyncSession = Depends(get_db),
) -> InvestigationOut:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Investigation name cannot be empty.")

    now = datetime.now(timezone.utc)
    inv = Investigation(
        id=uuid.uuid4(),
        name=name,
        description=payload.description.strip() if payload.description else None,
        created_at=now,
        updated_at=now,
    )
    db.add(inv)
    await db.commit()
    await db.refresh(inv)
    out = InvestigationOut.model_validate(inv)
    out.file_count = 0
    return out


@router.patch(
    "/{investigation_id}",
    response_model=InvestigationOut,
    summary="Rename or update an investigation",
)
async def update_investigation(
    investigation_id: uuid.UUID,
    payload: InvestigationUpdate,
    db: AsyncSession = Depends(get_db),
) -> InvestigationOut:
    res = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    inv = res.scalars().first()
    if inv is None:
        raise HTTPException(status_code=404, detail="Investigation not found.")

    if payload.name is not None:
        cleaned = payload.name.strip()
        if not cleaned:
            raise HTTPException(status_code=422, detail="Investigation name cannot be empty.")
        inv.name = cleaned
    if payload.description is not None:
        inv.description = payload.description.strip() or None
    inv.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(inv)

    cnt_res = await db.execute(
        select(func.count()).where(EvidenceFile.investigation_id == investigation_id)
    )
    out = InvestigationOut.model_validate(inv)
    out.file_count = cnt_res.scalar() or 0
    return out


@router.delete(
    "/{investigation_id}",
    status_code=204,
    summary="Delete an investigation",
    description=(
        "Deletes an investigation. By default (delete_files=false), files are kept and "
        "marked unassigned. Pass delete_files=true to cascade-delete all files in storage, "
        "PostgreSQL, and Neo4j."
    ),
)
async def delete_investigation(
    investigation_id: uuid.UUID,
    delete_files: bool = Query(False),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    inv = res.scalars().first()
    if inv is None:
        raise HTTPException(status_code=404, detail="Investigation not found.")

    files_res = await db.execute(
        select(EvidenceFile).where(EvidenceFile.investigation_id == investigation_id)
    )
    files = files_res.scalars().all()

    if delete_files:
        storage = get_storage_backend()
        from app.orchestration.graph_db import delete_document_from_graph

        for f in files:
            if f.storage_path:
                try:
                    storage.delete(f.storage_path)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Storage delete failed for %s: %s", f.storage_path, exc)
            if f.processed_storage_path:
                try:
                    storage.delete(f.processed_storage_path)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Processed storage delete failed for %s: %s", f.processed_storage_path, exc)
            try:
                await asyncio.to_thread(delete_document_from_graph, str(f.id))
            except Exception as exc:  # noqa: BLE001
                logger.warning("Neo4j delete failed for %s: %s", f.id, exc)
            await db.delete(f)
    else:
        for f in files:
            f.investigation_id = None
        if files:
            from app.orchestration.graph_db import sync_document_investigations
            try:
                await asyncio.to_thread(
                    sync_document_investigations,
                    [(str(f.id), None) for f in files],
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("Neo4j batch unassign failed for investigation %s: %s", investigation_id, exc)

    await db.delete(inv)
    await db.commit()
    return Response(status_code=204)
