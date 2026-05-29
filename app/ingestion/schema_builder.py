"""
Builds the Unified Evidence Schema JSON from a processing result.

Output matches the schema defined in architecture_design.md §5.
"""

from datetime import datetime, timezone
import os

from app.ingestion.models import EvidenceFile
from app.ingestion.processors.base import ProcessingResult


def build_unified_schema(
    evidence: EvidenceFile,
    result: ProcessingResult,
) -> dict:
    """Assemble the Unified Evidence Schema for a processed file.

    Args:
        evidence: The DB record for this file.
        result: Output from the processor.

    Returns:
        A dict matching the Unified Evidence Schema specification.
    """
    try:
        file_size = os.path.getsize(evidence.storage_path)
    except OSError:
        file_size = 0

    language = result.metadata.pop("language", "en")
    quality_score = result.metadata.pop("language_probability", None)

    return {
        "evidence_id": str(evidence.id),
        "file_name": evidence.file_name,
        "file_type": evidence.file_type,
        "source_mime_type": evidence.source_mime_type,
        "original_file_hash": evidence.file_hash,
        "file_size_bytes": file_size,
        "language": language,
        "extraction_quality_score": quality_score,
        "upload_timestamp": evidence.uploaded_at.isoformat(),
        "metadata": result.metadata,
        "content": result.content,
        "chunks": result.chunks,
        "pages": result.pages,
        "processing_history": [
            {
                "action": "UPLOADED",
                "timestamp": evidence.uploaded_at.isoformat(),
            },
            {
                "action": result.processing_action,
                "tool": result.tool_name,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        ],
    }
