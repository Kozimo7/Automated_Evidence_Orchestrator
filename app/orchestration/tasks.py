"""
Celery task for graph ingestion.

Triggered automatically after the ingestion pipeline marks a file as COMPLETED.
Reads the normalised JSON from the database and calls the graph ingest service.
"""

import json
import logging

from app.core.database import SyncSessionLocal
from app.ingestion.models import EvidenceFile
from app.orchestration.graph_ingest import ingest_document_to_graph
from app.worker.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(bind=True, name="orchestration.ingest_to_graph", max_retries=3)
def ingest_to_graph(self, evidence_id: str) -> dict:
    """Load normalised JSON from DB and populate Neo4j.

    This task is chained after ``ingestion.process_file`` completes
    so the graph always stays in sync with the ingestion pipeline.

    Args:
        evidence_id: UUID string of the EvidenceFile record.

    Returns:
        Summary dict from ``ingest_document_to_graph``.
    """
    logger.info("▶ Graph ingestion starting for evidence_id=%s", evidence_id)

    with SyncSessionLocal() as session:
        evidence = session.query(EvidenceFile).filter_by(id=evidence_id).first()
        if evidence is None:
            logger.error("EvidenceFile not found: %s", evidence_id)
            return {"status": "FAILED", "error": "Record not found"}

        if evidence.status != "PROCESSING":
            logger.warning(
                "Evidence %s is in status %s — skipping graph ingestion",
                evidence_id,
                evidence.status,
            )
            return {"status": "SKIPPED", "reason": f"Status is {evidence.status}"}

        if not evidence.normalised_json:
            logger.error("No normalised JSON found for evidence_id=%s", evidence_id)
            return {"status": "FAILED", "error": "No normalised JSON"}

        try:
            unified_json = json.loads(evidence.normalised_json)
        except json.JSONDecodeError as exc:
            logger.error("Failed to parse normalised JSON: %s", exc)
            return {"status": "FAILED", "error": str(exc)}

        inv_id_str = str(evidence.investigation_id) if evidence.investigation_id else None

    def update_progress(step: str, progress: int):
        self.update_state(state="PROGRESS", meta={"step": step, "progress": progress})

    try:
        result = ingest_document_to_graph(
            unified_json,
            progress_callback=update_progress,
            investigation_id=inv_id_str,
        )
        logger.info("✔ Graph ingestion complete for evidence_id=%s", evidence_id)
        
        # Mark as fully COMPLETED in Postgres now that graph ingestion is done
        with SyncSessionLocal() as session:
            evidence_final = session.query(EvidenceFile).filter_by(id=evidence_id).first()
            if evidence_final:
                evidence_final.status = "COMPLETED"
                session.commit()
                
        return {"status": "COMPLETED", **result}
    except Exception as exc:
        logger.exception("Graph ingestion failed for evidence_id=%s", evidence_id)
        raise self.retry(exc=exc, countdown=60)
