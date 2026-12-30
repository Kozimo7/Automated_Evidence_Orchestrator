import json
import logging
import os
import tempfile
from pathlib import Path

from app.core.config import get_settings
from app.core.database import SyncSessionLocal
from app.core.storage import get_storage_backend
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
    2. Download the original file from storage to a temp path
    3. Route to the correct processor (document / audio-video)
    4. Build the Unified Evidence Schema
    5. Upload the processed JSON to storage and update DB
    6. Clean up the temporary file
    7. Chain → orchestration.ingest_to_graph
    """
    logger.info("▶ Starting processing for evidence_id=%s", evidence_id)

    storage = get_storage_backend()

    with SyncSessionLocal() as session:
        evidence = session.query(EvidenceFile).filter_by(id=evidence_id).first()
        if evidence is None:
            logger.error("EvidenceFile not found: %s", evidence_id)
            return {"status": "FAILED", "error": "Record not found in database"}

        tmp_path = None
        try:
            # ── Mark as PROCESSING ───────────────────────────────
            evidence.status = "PROCESSING"
            session.commit()
            
            self.update_state(state="PROGRESS", meta={"step": "Downloading original file...", "progress": 10})

            # ── Download original to a temp file ─────────────────
            logger.info(
                "Downloading file from storage: %s", evidence.storage_path,
            )
            raw_bytes = storage.download(evidence.storage_path)
            suffix = Path(evidence.file_name).suffix
            with tempfile.NamedTemporaryFile(
                delete=False, suffix=suffix, dir=tempfile.gettempdir(),
            ) as tmp:
                tmp.write(raw_bytes)
                tmp_path = tmp.name

            logger.info(
                "Processing file=%s type=%s mime=%s (temp=%s)",
                evidence.file_name,
                evidence.file_type,
                evidence.source_mime_type,
                tmp_path,
            )
            
            from app.core.compute_settings import should_use_colab
            use_colab = should_use_colab()
            if evidence.file_type in ("audio", "video"):
                parse_label = "Transcribing via Whisper large-v3-turbo (Colab GPU)..." if use_colab else f"Transcribing {evidence.file_type} locally..."
            elif evidence.file_type in ("pdf", "photo"):
                parse_label = f"Parsing {evidence.file_type} via Unstructured hi_res (Colab GPU)..." if use_colab else f"Parsing {evidence.file_type} locally..."
            else:
                parse_label = f"Parsing {evidence.file_type} locally (fast path)..."

            self.update_state(state="PROGRESS", meta={"step": parse_label, "progress": 25})

            # ── Route to the correct processor ───────────────────
            processor = get_processor(evidence.file_type)
            result = processor.extract(tmp_path, evidence.source_mime_type)

            self.update_state(
                state="PROGRESS",
                meta={"step": f"Parsed {len(result.chunks)} chunk(s) — saving normalized JSON...", "progress": 75},
            )

            # ── Build Unified Evidence Schema ────────────────────
            unified_schema = build_unified_schema(
                evidence, result, file_size_bytes=len(raw_bytes),
            )

            # ── Upload processed JSON to storage ─────────────────
            json_bytes = json.dumps(
                unified_schema, indent=2, ensure_ascii=False,
            ).encode("utf-8")

            processed_key = f"processed/{evidence.file_type}/{evidence_id}.json"
            storage.upload(json_bytes, processed_key)

            # ── Update DB ────────────────────────────────────────
            evidence.normalised_json = json.dumps(unified_schema, ensure_ascii=False)
            evidence.processed_storage_path = processed_key
            # Note: status remains 'PROCESSING' until graph ingestion completes.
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

        finally:
            # ── Clean up temporary file ──────────────────────────
            if tmp_path and os.path.exists(tmp_path):
                os.unlink(tmp_path)
                logger.debug("Cleaned up temp file: %s", tmp_path)

    logger.info("✔ Completed processing for evidence_id=%s", evidence_id)

    # ── Chain: populate the Knowledge Graph ──────────────────────
    self.update_state(state="PROGRESS", meta={"step": "Enqueueing Knowledge Graph task...", "progress": 95})
    # Import here to avoid circular imports at module load time
    from app.orchestration.tasks import ingest_to_graph  # noqa: PLC0415
    ingest_to_graph.apply_async(args=[evidence_id], task_id=f"graph_{evidence_id}", priority=9)
    logger.info("↳ Enqueued graph ingestion for evidence_id=%s with priority=9", evidence_id)

    return {"status": "COMPLETED", "evidence_id": evidence_id}
