"""
Orchestration API Router
========================

Endpoints:
  GET   /orchestration/directory                  — Categorized People, Orgs, Locations, Assets, Claims, Docs
  GET   /orchestration/documents/{doc_id}/dossier — Per-file breakdown (entities, X—[VERB]→Y, X→Y→Z, claims)
  GET   /orchestration/entities/dossier           — Cross-file structured entity profile
  GET   /orchestration/claims/{claim_id}          — Claim provenance (LLM claim + verbatim/matched source text)
  PATCH /orchestration/claims/{claim_id}          — Persist journalist verification status & note
  POST  /orchestration/query                      — Ranked evidence query
  POST  /orchestration/graph                      — Focused bidirectional ego-graph with real verbs
  POST  /orchestration/ingest/{evidence_id}       — Trigger graph ingestion
  GET   /orchestration/nodes/{node_type}          — Nodes by Neo4j label
"""

from datetime import date
import logging

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, status

from app.orchestration.retriever import (
    retrieve_claim_provenance,
    retrieve_directory,
    retrieve_document_dossier,
    retrieve_entity_dossier,
    retrieve_entity_graph,
    retrieve_evidence,
    retrieve_nodes_by_type,
    update_claim_verification,
)
from app.orchestration.schemas import (
    ClaimVerificationUpdate,
    EvidenceQueryRequest,
    EvidenceQueryResponse,
    GraphQueryRequest,
    GraphQueryResponse,
)
from app.orchestration.tasks import ingest_to_graph

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/orchestration", tags=["Orchestration"])


@router.get(
    "/directory",
    summary="Get categorized investigation directory",
    description="Returns People, Organizations, Locations, Assets, Claims, and Documents scoped to an investigation.",
)
def get_directory(
    investigation_id: str | None = Query(None, description="Investigation UUID, 'all', or 'unassigned'"),
):
    try:
        return retrieve_directory(investigation_id=investigation_id)
    except Exception as exc:
        logger.exception("Directory query failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Directory query failed: {exc}",
        ) from exc


@router.get(
    "/documents/{doc_id}/dossier",
    summary="Get per-file intelligence dossier",
    description="Returns categorized entities (with cross-file counts), X—[VERB]→Y relations, X→Y→Z chains, and claims for one file.",
)
def get_document_dossier(
    doc_id: str,
    investigation_id: str | None = Query(None, description="Optional investigation scope for cross-file counts"),
):
    try:
        return retrieve_document_dossier(doc_id=doc_id, investigation_id=investigation_id)
    except Exception as exc:
        logger.exception("Document dossier query failed for %s", doc_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Document dossier failed: {exc}",
        ) from exc


@router.get(
    "/entities/dossier",
    summary="Get structured cross-file entity dossier",
    description="Returns bidirectional relations, 2-hop X→Y→Z chains, related claims, and ranked source documents for an entity.",
)
def get_entity_dossier(
    name: str = Query(..., min_length=1, description="Entity name"),
    investigation_date: date | None = Query(None),
    min_trust: float = Query(0.0, ge=0.0, le=1.0),
    investigation_id: str | None = Query(None),
):
    try:
        return retrieve_entity_dossier(
            entity_name=name,
            investigation_date=investigation_date,
            min_trust_threshold=min_trust,
            investigation_id=investigation_id,
        )
    except Exception as exc:
        logger.exception("Entity dossier query failed for %r", name)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Entity dossier failed: {exc}",
        ) from exc


@router.get(
    "/claims/{claim_id}",
    summary="Get full claim provenance with verbatim/matched source text",
)
def get_claim_provenance(
    claim_id: str,
    investigation_id: str | None = Query(None),
):
    try:
        res = retrieve_claim_provenance(claim_id=claim_id, investigation_id=investigation_id)
    except Exception as exc:
        logger.exception("Claim provenance query failed for %s", claim_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Claim provenance failed: {exc}",
        ) from exc
    if res is None:
        raise HTTPException(status_code=404, detail="Claim not found.")
    return res


@router.patch(
    "/claims/{claim_id}",
    summary="Update journalist verification status and editorial note for a claim",
)
def patch_claim_verification(
    claim_id: str,
    payload: ClaimVerificationUpdate,
):
    try:
        res = update_claim_verification(
            claim_id=claim_id,
            status=payload.status,
            note=payload.verification_note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Claim verification update failed for %s", claim_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Claim update failed: {exc}",
        ) from exc
    if res is None:
        raise HTTPException(status_code=404, detail="Claim not found.")
    return res


@router.post(
    "/query",
    response_model=EvidenceQueryResponse,
    summary="Query evidence for an entity",
)
def query_evidence(body: EvidenceQueryRequest) -> EvidenceQueryResponse:
    logger.info(
        "Evidence query — entity=%r investigation_date=%s investigation_id=%s",
        body.entity_name,
        body.investigation_date,
        body.investigation_id,
    )
    try:
        result = retrieve_evidence(
            entity_name=body.entity_name,
            investigation_date=body.investigation_date,
            min_trust_threshold=body.min_trust_threshold,
            max_results=body.max_results,
            investigation_id=body.investigation_id,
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
    summary="Get focused entity ego-graph",
)
def query_graph(body: GraphQueryRequest) -> GraphQueryResponse:
    logger.info(
        "Graph query — entity=%r depth=%d investigation_date=%s investigation_id=%s",
        body.entity_name,
        body.depth,
        body.investigation_date,
        body.investigation_id,
    )
    try:
        result = retrieve_entity_graph(
            entity_name=body.entity_name,
            investigation_date=body.investigation_date,
            depth=body.depth,
            investigation_id=body.investigation_id,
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
)
def trigger_ingest(evidence_id: str, background_tasks: BackgroundTasks):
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
)
def get_nodes_by_type(
    node_type: str,
    limit: int = 50,
    investigation_id: str | None = Query(None),
):
    try:
        return retrieve_nodes_by_type(
            node_type=node_type,
            limit=limit,
            investigation_id=investigation_id,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as exc:
        logger.exception("Node type query failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Graph query failed: {exc}",
        ) from exc
