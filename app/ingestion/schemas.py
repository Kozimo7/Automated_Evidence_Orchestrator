"""Pydantic schemas for the Ingestion API request/response models."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UploadResult(BaseModel):
    """Result for a single file in a batch upload."""

    evidence_id: uuid.UUID
    file_name: str
    file_hash: str
    status: str
    message: str


class BatchUploadResponse(BaseModel):
    """Returned after a successful batch upload."""

    results: list[UploadResult]
    summary_message: str


class EvidenceFileOut(BaseModel):
    """Full read-only representation of an evidence record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    file_name: str
    file_type: str
    source_mime_type: str
    file_hash: str
    status: str
    storage_path: str
    processed_storage_path: str | None = None
    uploaded_at: datetime
    progress: int | None = None
    stage: str | None = None
    error: str | None = None
