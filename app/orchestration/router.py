"""
Orchestration API Router
========================

Exposes three endpoints:

  POST /orchestration/query
      Retrieve ranked evidence for an entity, with trust scores and
      claim-level confidence, optionally scoped to a historical window.

  POST /orchestration/graph
      Return the entity relationship subgraph (nodes + edges) for
      visualisation by the React frontend.

  POST /orchestration/ingest/{evidence_id}
      Manually trigger graph ingestion for an already-processed file.
      (Normally called automatically via the Celery task chain.)
"""

import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException, status

from app.orchestration.retriever import retrieve_evidence, retrieve_entity_graph
from app.orchestration.schemas import (
    EvidenceQueryRequest,
    EvidenceQueryResponse,
    GraphQueryRequest,
    GraphQueryResponse,
    ManualIngestRequest,
)
from app.orchestration.tasks import ingest_to_graph

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/orchestration", tags=["Orchestration"])


@router.post(
    "/query",
    response_model=EvidenceQueryResponse,
    summary="Query evidence for an entity",
    description=(
        "Retrieves all evidence linked to the given entity from the Knowledge Graph, "
        "computes per-evidence trust scores T(e) and an aggregated claim confidence, "
        "optionally scoped to a historical investigation window."
    ),
)
def query_evidence(body: EvidenceQueryRequest) -> EvidenceQueryResponse:
    """Retrieve and rank evidence for an entity."""
    logger.info(
        "Evidence query — entity=%r investigation_date=%s",
        body.entity_name,
        body.investigation_date,
    )
    try:
        result = retrieve_evidence(
            entity_name=body.entity_name,
            investigation_date=body.investigation_date,
            min_trust_threshold=body.min_trust_threshold,
            max_results=body.max_results,
        )
    except Exception as exc:
        logger.exception("Evidence query failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Graph query failed: {exc}",
        ) from exc

    return EvidenceQueryResponse(**result)


@router.post(
    "/graph",
    response_model=GraphQueryResponse,
    summary="Get entity relationship subgraph",
    description=(
        "Returns all nodes and edges within N hops of an entity, "
        "filtered to relationships valid at the given investigation date. "
        "Suitable for rendering a network graph in the frontend."
    ),
)
def query_graph(body: GraphQueryRequest) -> GraphQueryResponse:
    """Return the relationship subgraph around an entity."""
    logger.info(
        "Graph query — entity=%r depth=%d investigation_date=%s",
        body.entity_name,
        body.depth,
        body.investigation_date,
    )
    try:
        result = retrieve_entity_graph(
            entity_name=body.entity_name,
            investigation_date=body.investigation_date,
            depth=body.depth,
        )
    except Exception as exc:
        logger.exception("Graph query failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Graph query failed: {exc}",
        ) from exc

    return GraphQueryResponse(**result)


@router.post(
    "/ingest/{evidence_id}",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Manually trigger graph ingestion",
    description=(
        "Enqueues a Celery task to populate Neo4j from an already-processed "
        "EvidenceFile. Normally called automatically by the ingestion pipeline."
    ),
)
def trigger_ingest(evidence_id: str, background_tasks: BackgroundTasks):
    """Manually kick off graph ingestion for an evidence file."""
    logger.info("Manual graph ingestion triggered for evidence_id=%s", evidence_id)
    ingest_to_graph.delay(evidence_id)
    return {
        "status": "QUEUED",
        "evidence_id": evidence_id,
        "message": "Graph ingestion task enqueued.",
    }


@router.get(
    "/nodes/{node_type}",
    summary="Get all nodes of a specific type",
    description="Returns nodes of a specific type along with their immediate connections.",
)
def get_nodes_by_type(node_type: str, limit: int = 50):
    from app.orchestration.retriever import retrieve_nodes_by_type
    try:
        result = retrieve_nodes_by_type(node_type=node_type, limit=limit)
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as exc:
        logger.exception("Node type query failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Graph query failed: {exc}",
        ) from exc
