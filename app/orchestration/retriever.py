"""
Evidence Retriever
==================

Implements **hybrid search** (vector similarity + graph traversal) against Neo4j
to retrieve evidence chains for a given query or entity, optionally scoped to a
historical investigation window.

Two retrieval modes:
  1. **Hybrid search** (``retrieve_evidence``):
     Embed the query → vector-search :Chunk nodes → traverse to parent
     :Document, linked :Entity, and :Claim nodes → score and rank.
  2. **Entity graph** (``retrieve_entity_graph``):
     Case-insensitive fuzzy name match (CONTAINS) → multi-hop relationship
     traversal → return subgraph for visual rendering.

Uses the trust scorer to re-compute per-evidence T(e) at query time (since
investigation_date may vary per query), then aggregates claim-level confidence.
"""

import logging
from datetime import date
from typing import Any

from app.orchestration.embeddings import get_embedding
from app.orchestration.graph_db import get_session
from app.orchestration.trust_scorer import compute_claim_confidence, compute_trust_score

logger = logging.getLogger(__name__)


def retrieve_evidence(
    entity_name: str,
    investigation_date: date | None = None,
    min_trust_threshold: float = 0.10,
    max_results: int = 20,
) -> dict[str, Any]:
    """Retrieve evidence using hybrid search (vector similarity + graph traversal).

    Pipeline:
      1. Embed the query text via the local Ollama model.
      2. Perform a vector similarity search against :Chunk node embeddings
         to find the most semantically relevant text chunks.
      3. Traverse from matched chunks to parent :Document nodes.
      4. Fall back to exact entity name matching if vector search yields
         no results (ensures backward compatibility).
      5. For each document, gather linked entities, claims, and relationships.
      6. Compute query-time trust scores and aggregate claim confidence.

    Args:
        entity_name: Name of the entity or natural-language query.
        investigation_date: Point-in-time anchor for the investigation.
        min_trust_threshold: Exclude evidence with T(e) below this value.
        max_results: Maximum number of evidence records to return.

    Returns:
        Dict with keys: entity, investigation_date, evidence, claim_confidence.
    """
    anchor = investigation_date or date.today()

    with get_session() as session:
        # ── 1. Hybrid search: vector similarity on :Chunk embeddings ──────────
        doc_records = []
        try:
            query_embedding = get_embedding(entity_name)
            vector_result = session.run(
                """
                CALL db.index.vector.queryNodes(
                    'chunk_embeddings', $top_k, $embedding
                )
                YIELD node AS chunk, score AS similarity
                MATCH (d:Document)-[:HAS_CHUNK]->(chunk)
                WHERE d.publication_date IS NULL
                   OR d.publication_date <= $anchor
                RETURN DISTINCT
                    d.id                  AS doc_id,
                    d.title               AS title,
                    d.source_type         AS source_type,
                    d.publication_date    AS publication_date,
                    d.original_file_hash  AS file_hash,
                    d.trust_score         AS stored_trust_score,
                    max(similarity)       AS vector_similarity
                ORDER BY vector_similarity DESC
                LIMIT $limit
                """,
                embedding=query_embedding,
                top_k=max_results * 2,   # over-fetch to allow filtering
                anchor=anchor.isoformat(),
                limit=max_results,
            )
            doc_records = [dict(r) for r in vector_result]
            logger.info(
                "Vector search returned %d documents for query=%r",
                len(doc_records), entity_name,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "Vector search failed (falling back to exact match): %s", exc
            )

        # ── 2. Fallback: fuzzy entity name match (case-insensitive CONTAINS) ──
        if not doc_records:
            logger.info("Falling back to fuzzy entity match for %r", entity_name)
            fallback_result = session.run(
                """
                MATCH (e:Entity)<-[:MENTIONS]-(d:Document)
                WHERE toLower(e.name) CONTAINS $name_lower
                  AND (d.publication_date IS NULL
                       OR d.publication_date <= $anchor)
                RETURN
                    d.id                  AS doc_id,
                    d.title               AS title,
                    d.source_type         AS source_type,
                    d.publication_date    AS publication_date,
                    d.original_file_hash  AS file_hash,
                    d.trust_score         AS stored_trust_score
                LIMIT $limit
                """,
                name_lower=entity_name.strip().lower(),
                anchor=anchor.isoformat(),
                limit=max_results,
            )
            doc_records = [dict(r) for r in fallback_result]

        # ── 3. Score and enrich each document ────────────────────────────────
        evidence_list = []
        for rec in doc_records:
            doc_id = rec["doc_id"]
            pub_date_str = rec.get("publication_date")
            pub_date = (
                date.fromisoformat(pub_date_str[:10]) if pub_date_str else date.today()
            )

            # Re-compute trust score at query time with the investigation_date
            corroboration = _get_corroboration_count(session, doc_id)
            has_conflict = _check_for_conflict(session, doc_id)

            trust_score = compute_trust_score(
                source_type=rec.get("source_type", "press_release"),
                document_date=pub_date,
                corroboration_count=corroboration,
                has_conflict=has_conflict,
                investigation_date=anchor,
            )

            if trust_score < min_trust_threshold:
                continue

            # Get relationships this document asserts for the entity
            relations = _get_entity_relations(session, entity_name, doc_id, anchor)

            # Get claims linked to this document
            claims = _get_document_claims(session, doc_id)

            # Get up to 5 chunks linked to this document
            chunks = _get_document_chunks(session, doc_id)

            evidence_list.append({
                "doc_id": doc_id,
                "title": rec.get("title"),
                "source_type": rec.get("source_type"),
                "publication_date": pub_date_str,
                "file_hash": rec.get("file_hash"),
                "trust_score": trust_score,
                "corroboration_count": corroboration,
                "has_conflict": has_conflict,
                "relations": relations,
                "claims": claims,
                "chunks": chunks,
            })

        # ── 4. Compute claim-level confidence across all evidence ─────────────
        trust_scores = [e["trust_score"] for e in evidence_list]
        claim_confidence = compute_claim_confidence(trust_scores)

        return {
            "entity": entity_name,
            "investigation_date": anchor.isoformat(),
            "claim_confidence": claim_confidence,
            "evidence_count": len(evidence_list),
            "evidence": sorted(evidence_list, key=lambda x: x["trust_score"], reverse=True),
        }


def retrieve_entity_graph(
    entity_name: str,
    investigation_date: date | None = None,
    depth: int = 2,
) -> dict[str, Any]:
    """Return the subgraph around an entity for visual rendering.

    Scoped to relationships valid within the investigation window.

    Args:
        entity_name: Central entity name.
        investigation_date: Point-in-time anchor.
        depth: Number of hops from the central entity (max 3).

    Returns:
        Dict with ``nodes`` and ``edges`` lists suitable for a graph UI.
    """
    anchor = investigation_date or date.today()
    depth = min(depth, 3)

    with get_session() as session:
        result = session.run(
            f"""
            MATCH path = (e:Entity)-[r:RELATED_TO*1..{depth}]->(b:Entity)
            WHERE toLower(e.name) CONTAINS $name_lower
              AND (r[0].valid_from IS NULL OR r[0].valid_from <= $anchor)
              AND (r[0].valid_to   IS NULL OR r[0].valid_to   >= $anchor)
            RETURN
                nodes(path)         AS nodes,
                relationships(path) AS rels
            LIMIT 100
            """,
            name_lower=entity_name.strip().lower(),
            anchor=anchor.isoformat(),
        )

        node_map: dict[str, dict] = {}
        edges: list[dict] = []

        for record in result:
            for node in record["nodes"]:
                nid = node.element_id
                if nid not in node_map:
                    node_map[nid] = {
                        "id": node.get("id") or nid,
                        "name": node.get("name") or node.get("title") or node.get("text") or "Unknown",
                        "type": list(node.labels)[0] if node.labels else "Unknown",
                        "trust_score": node.get("trust_score"),
                        "file_hash": node.get("file_hash"),
                    }
            for rel in record["rels"]:
                edges.append({
                    "source": rel.start_node.get("id") or rel.start_node.element_id,
                    "target": rel.end_node.get("id") or rel.end_node.element_id,
                    "relation_type": rel.type if hasattr(rel, 'type') else rel.get("relation_type", ""),
                    "valid_from": rel.get("valid_from"),
                    "valid_to": rel.get("valid_to"),
                    "weight": rel.get("weight", 1.0),
                })

    return {
        "entity": entity_name,
        "investigation_date": anchor.isoformat(),
        "nodes": list(node_map.values()),
        "edges": edges,
    }


def retrieve_nodes_by_type(node_type: str, limit: int = 50) -> dict[str, Any]:
    """Return nodes of a specific type and their immediate connections."""
    valid_types = {"Entity", "Document", "Claim", "Chunk"}
    if node_type not in valid_types:
        raise ValueError(f"Invalid node type: {node_type}")
        
    with get_session() as session:
        # Match nodes of the requested type, and optionally their immediate neighbors
        result = session.run(
            f"""
            MATCH (n:{node_type})
            WITH n LIMIT $limit
            OPTIONAL MATCH (n)-[r]-(m)
            RETURN n, r, m
            """,
            limit=limit,
        )

        node_map: dict[str, dict] = {}
        edges: list[dict] = []

        for record in result:
            n = record.get("n")
            if n and n.element_id not in node_map:
                node_map[n.element_id] = {
                    "id": n.get("id") or n.element_id,  # Preserve UUID for Documents
                    "name": n.get("name") or n.get("title") or n.get("text") or "Unknown",
                    "type": list(n.labels)[0] if n.labels else node_type,
                    "trust_score": n.get("trust_score"),
                    "source_type": n.get("source_type"),
                    "status": n.get("status"),
                    "file_hash": n.get("file_hash"),
                }

            r = record.get("r")
            m = record.get("m")
            if r and m:
                if m.element_id not in node_map:
                    node_map[m.element_id] = {
                        "id": m.get("id") or m.element_id,
                        "name": m.get("name") or m.get("title") or m.get("text") or "Unknown",
                        "type": list(m.labels)[0] if m.labels else "Unknown",
                        "trust_score": m.get("trust_score"),
                        "source_type": m.get("source_type"),
                        "status": m.get("status"),
                        "file_hash": m.get("file_hash"),
                    }
                edges.append({
                    "source": r.start_node.get("id") or r.start_node.element_id,
                    "target": r.end_node.get("id") or r.end_node.element_id,
                    "relation_type": r.type,
                })

    return {
        "nodes": list(node_map.values()),
        "edges": edges,
    }


# ── Private helpers ───────────────────────────────────────────────────────────

def _get_corroboration_count(session, doc_id: str) -> int:
    """Count other documents that share at least one entity with this doc."""
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[:MENTIONS]->(e:Entity)<-[:MENTIONS]-(other:Document)
        WHERE other.id <> $doc_id
        RETURN count(DISTINCT other) AS cnt
        """,
        doc_id=doc_id,
    )
    record = result.single()
    return record["cnt"] if record else 0


def _check_for_conflict(session, doc_id: str) -> bool:
    """Return True if this document contradicts a high-trust source (T > 0.75)."""
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[:CONTRADICTS]->(c:Claim)
              <-[:SUPPORTS]-(other:Document)
        WHERE other.trust_score > 0.75
        RETURN count(other) AS cnt
        """,
        doc_id=doc_id,
    )
    record = result.single()
    return (record["cnt"] if record else 0) > 0


def _get_entity_relations(
    session,
    entity_name: str,
    doc_id: str,
    anchor: date,
) -> list[dict]:
    """Get all bi-temporally valid relationships asserted by a specific document."""
    result = session.run(
        """
        MATCH (a:Entity)-[r:RELATED_TO {source_doc_id: $doc_id}]->(b:Entity)
        WHERE toLower(a.name) CONTAINS $name_lower
          AND (r.valid_from IS NULL OR r.valid_from <= $anchor)
          AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
        RETURN
            a.name           AS subject,
            r.relation_type  AS predicate,
            b.name           AS object,
            b.type           AS object_type,
            r.valid_from     AS valid_from,
            r.valid_to       AS valid_to
        """,
        name_lower=entity_name.strip().lower(),
        doc_id=doc_id,
        anchor=anchor.isoformat(),
    )
    return [dict(r) for r in result]


def _get_document_claims(session, doc_id: str) -> list[dict]:
    """Get all claims linked to a document via SUPPORTS or CONTRADICTS edges."""
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[r:SUPPORTS|CONTRADICTS]->(c:Claim)
        RETURN
            c.id     AS claim_id,
            c.text   AS claim_text,
            c.status AS status,
            type(r)  AS relationship
        """,
        doc_id=doc_id,
    )
    return [dict(r) for r in result]


def _get_document_chunks(session, doc_id: str, limit: int = 5) -> list[dict]:
    """Get up to `limit` chunks for a document."""
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[:HAS_CHUNK]->(c:Chunk)
        RETURN
            c.id   AS chunk_id,
            c.text AS text
        LIMIT $limit
        """,
        doc_id=doc_id,
        limit=limit,
    )
    return [dict(r) for r in result]
