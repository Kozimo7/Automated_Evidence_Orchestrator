"""
ORM models for Investigations (case folders) and ingested EvidenceFiles.

Maps to ``investigations`` and ``evidence_files`` tables in PostgreSQL.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Investigation(Base):
    """A top-level investigative project / case folder."""

    __tablename__ = "investigations"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True,
        default=uuid.uuid4,
    )
    name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
        comment="Human-readable investigation title (e.g. 'Hexi Pharma')",
    )
    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        default=None,
        comment="Optional brief scope or case summary",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self) -> str:
        return f"<Investigation id={self.id} name={self.name!r}>"


class EvidenceFile(Base):
    """Represents a single piece of uploaded evidence."""

    __tablename__ = "evidence_files"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True,
        default=uuid.uuid4,
    )
    investigation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("investigations.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
        index=True,
        comment="Owning investigation/case folder (nullable for unassigned)",
    )
    file_name: Mapped[str] = mapped_column(String(500), comment="Original upload filename")
    file_type: Mapped[str] = mapped_column(
        String(50), comment="Category: pdf, photo, audio, video, etc."
    )
    source_mime_type: Mapped[str] = mapped_column(String(255), comment="MIME type from upload")
    file_hash: Mapped[str] = mapped_column(
        String(64), index=True, comment="SHA-256 hex digest — immutable evidence fingerprint"
    )
    status: Mapped[str] = mapped_column(
        String(20),
        default="PENDING",
        index=True,
        comment="PENDING | PROCESSING | COMPLETED | FAILED",
    )
    storage_path: Mapped[str] = mapped_column(
        String(1000), comment="Relative path to raw file in local storage"
    )
    # Nullable — will hold the normalised JSON output after processing
    normalised_json: Mapped[str | None] = mapped_column(
        Text, nullable=True, default=None,
        comment="Unified Evidence Schema JSON (populated after processing)",
    )
    processed_storage_path: Mapped[str | None] = mapped_column(
        String(1000), nullable=True, default=None,
        comment="Storage key/path for the processed JSON output",
    )
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self) -> str:
        return (
            f"<EvidenceFile id={self.id} name={self.file_name!r} "
            f"status={self.status} hash={self.file_hash[:12]}…>"
        )
