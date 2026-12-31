"""Pydantic schemas for the Ingestion & Investigations API request/response models."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class InvestigationCreate(BaseModel):
    """Create a new investigative project / folder."""

    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)


class InvestigationUpdate(BaseModel):
    """Update an investigation's name or description."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)


class InvestigationOut(BaseModel):
    """Investigation metadata with live file count."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str | None = None
    created_at: datetime
    updated_at: datetime
    file_count: int = 0


class MoveInvestigationRequest(BaseModel):
    """Assign or unassign an evidence file to an investigation."""

    investigation_id: uuid.UUID | None = None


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
    investigation_id: uuid.UUID | None = None
    investigation_name: str | None = None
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
    entity_count: int | None = None
    claim_count: int | None = None
