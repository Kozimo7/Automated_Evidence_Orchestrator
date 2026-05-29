"""
Celery tasks for the Ingestion module.

Routes files to the appropriate processor (document or audio/video),
builds the Unified Evidence Schema, and persists the output.
"""

import json
import logging
from pathlib import Path

from app.core.config import get_settings
from app.core.database import SyncSessionLocal
from app.ingestion.models import EvidenceFile
from app.ingestion.processors import get_processor
from app.ingestion.schema_builder import build_unified_schema
from app.worker.celery_app import celery_app

logger = logging.getLogger(__name__)
settings = get_settings()


@celery_app.task(bind=True, name="ingestion.process_file", max_retries=3)
def process_file(self, evidence_id: str) -> dict:
    """
    Process an uploaded evidence file.

    1. Load the record from DB
    2. Route to the correct processor (document / audio-video)
    3. Build the Unified Evidence Schema
    4. Save JSON to storage/processed/ and update DB
    """
    logger.info("▶ Starting processing for evidence_id=%s", evidence_id)

    with SyncSessionLocal() as session:
        evidence = session.query(EvidenceFile).filter_by(id=evidence_id).first()
        if evidence is None:
            logger.error("EvidenceFile not found: %s", evidence_id)
            return {"status": "FAILED", "error": "Record not found in database"}

        try:
            # ── Mark as PROCESSING ───────────────────────────────
            evidence.status = "PROCESSING"
            session.commit()

            # ── Route to the correct processor ───────────────────
            logger.info(
                "Processing file=%s type=%s mime=%s",
                evidence.file_name,
                evidence.file_type,
                evidence.source_mime_type,
            )
            processor = get_processor(evidence.file_type)
            result = processor.extract(evidence.storage_path, evidence.source_mime_type)

            # ── Build Unified Evidence Schema ────────────────────
            unified_schema = build_unified_schema(evidence, result)

            # ── Save JSON to storage/processed/ ──────────────────
            processed_dir = Path(settings.PROCESSED_DIR) / evidence.file_type
            processed_dir.mkdir(parents=True, exist_ok=True)
            json_path = processed_dir / f"{evidence_id}.json"
            json_path.write_text(
                json.dumps(unified_schema, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )

            # ── Update DB ────────────────────────────────────────
            evidence.normalised_json = json.dumps(unified_schema, ensure_ascii=False)
            evidence.status = "COMPLETED"
            session.commit()

        except Exception as exc:
            session.rollback()
            # Re-fetch to update status (session may be in bad state)
            evidence = session.query(EvidenceFile).filter_by(id=evidence_id).first()
            if evidence:
                evidence.status = "FAILED"
                session.commit()
            logger.exception("Failed processing evidence_id=%s", evidence_id)
            raise self.retry(exc=exc, countdown=30)

    logger.info("✔ Completed processing for evidence_id=%s", evidence_id)
    return {"status": "COMPLETED", "evidence_id": evidence_id}
