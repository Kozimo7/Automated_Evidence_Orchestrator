"""
Pydantic schemas for the Orchestration API.
"""

from datetime import date

from pydantic import BaseModel, Field


# ── Request schemas ───────────────────────────────────────────────────────────

class EvidenceQueryRequest(BaseModel):
    """Query the evidence graph for an entity."""

    entity_name: str = Field(
        ...,
        description="Name of the entity to investigate (e.g. 'John Doe', 'Shell Corp Ltd').",
        examples=["John Doe"],
    )
    investigation_date: date | None = Field(
        default=None,
        description="Point-in-time anchor for the investigation (ISO 8601 date).",
        examples=["2020-06-30"],
    )
    min_trust_threshold: float = Field(
        default=0.10,
        ge=0.0,
        le=1.0,
        description="Minimum trust score T(e) for a piece of evidence to be included.",
    )
    max_results: int = Field(
        default=20,
        ge=1,
        le=100,
        description="Maximum number of evidence records to return.",
    )
    investigation_id: str | None = Field(
        default=None,
        description="Optional investigation UUID (or 'all' / 'unassigned') to scope results.",
    )


class GraphQueryRequest(BaseModel):
    """Return the focused entity relationship ego-graph for visualisation."""

    entity_name: str = Field(..., description="Central entity name.")
    investigation_date: date | None = Field(
        default=None,
        description="Point-in-time anchor. Defaults to today.",
    )
    depth: int = Field(
        default=2,
        ge=1,
        le=3,
        description="Number of relationship hops from the central entity.",
    )
    investigation_id: str | None = Field(
        default=None,
        description="Optional investigation UUID (or 'all' / 'unassigned') to scope results.",
    )


class ManualIngestRequest(BaseModel):
    """Manually trigger graph ingestion for an already-processed evidence file."""

    evidence_id: str = Field(..., description="UUID of the EvidenceFile record.")


class ClaimVerificationUpdate(BaseModel):
    """Update a claim's journalist verification status and optional note."""

    status: str = Field(..., description="UNVERIFIED | VERIFIED | DISPUTED")
    verification_note: str | None = Field(default=None, max_length=2000)


# ── Response schemas ──────────────────────────────────────────────────────────

class RelationRecord(BaseModel):
    subject: str
    predicate: str
    object: str
    object_type: str | None = None
    valid_from: str | None = None
    valid_to: str | None = None


class ClaimRecord(BaseModel):
    claim_id: str
    claim_text: str
    status: str | None = None
    relationship: str  # "SUPPORTS" or "CONTRADICTS"


class ChunkRecord(BaseModel):
    chunk_id: str
    text: str


class EvidenceRecord(BaseModel):
    doc_id: str
    title: str | None
    source_type: str | None
    publication_date: str | None
    file_hash: str | None
    trust_score: float
    corroboration_count: int
    has_conflict: bool
    relations: list[RelationRecord]
    claims: list[ClaimRecord] = []
    chunks: list[ChunkRecord] = []


class EvidenceQueryResponse(BaseModel):
    entity: str
    investigation_date: str
    claim_confidence: float = Field(
        description="Aggregated confidence across all evidence: 1 - ∏(1 - T(eᵢ))"
    )
    evidence_count: int
    evidence: list[EvidenceRecord]


class GraphNode(BaseModel):
    id: str
    name: str
    type: str
    entity_type: str | None = None
    hop: int | None = None


class GraphEdge(BaseModel):
    source: str
    target: str
    relation_type: str
    valid_from: str | None = None
    valid_to: str | None = None
    source_doc_id: str | None = None
    source_doc_title: str | None = None
    weight: float = 1.0


class GraphQueryResponse(BaseModel):
    entity: str
    investigation_date: str
    nodes: list[GraphNode]
    edges: list[GraphEdge]
