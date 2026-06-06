"""
Evidence Retriever
==================

Executes multi-hop Cypher queries against Neo4j to retrieve evidence chains
for a given entity or claim, optionally scoped to a historical investigation window.

Uses the trust scorer to re-compute per-evidence T(e) at query time (since
investigation_date may vary per query), then aggregates claim-level confidence.
"""

import logging
from datetime import date
from typing import Any

from app.orchestration.graph_db import get_session
from app.orchestration.trust_scorer import compute_claim_confidence, compute_trust_score

logger = logging.getLogger(__name__)


def retrieve_evidence(
    entity_name: str,
    investigation_date: date | None = None,
    min_trust_threshold: float = 0.10,
    max_results: int = 20,
) -> dict[str, Any]:
    """Retrieve all evidence chains linked to an entity from Neo4j.

    Performs a multi-hop traversal:
        Entity ← [:MENTIONS] ─ Document ─ [:SUPPORTS/:CONTRADICTS] → Claim

    Args:
        entity_name: Name of the entity to query (e.g. "John Doe").
        investigation_date: The point in time for the investigation.
            Documents published after this date are excluded.
            Defaults to today.
        min_trust_threshold: Exclude evidence with T(e) below this value.
        max_results: Maximum number of evidence records to return.

    Returns:
        Dict with keys: entity, investigation_date, evidence, claim_confidence.
    """
    anchor = investigation_date or date.today()

    with get_session() as session:
        # ── 1. Retrieve document-level evidence linked to the entity ──────────
        doc_result = session.run(
            """
            MATCH (e:Entity {name: $name})<-[:MENTIONS]-(d:Document)
            WHERE d.publication_date IS NULL
               OR d.publication_date <= $anchor
            RETURN
                d.id                  AS doc_id,
                d.title               AS title,
                d.source_type         AS source_type,
                d.publication_date    AS publication_date,
                d.original_file_hash  AS file_hash,
                d.trust_score         AS stored_trust_score
            LIMIT $limit
            """,
            name=entity_name,
            anchor=anchor.isoformat(),
            limit=max_results,
        )
        doc_records = [dict(r) for r in doc_result]

        # ── 2. For each document, get relationships involving this entity ──────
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
            })

        # ── 3. Compute claim-level confidence across all evidence ──────────────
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
            MATCH path = (e:Entity {{name: $name}})-[r:RELATED_TO*1..{depth}]->(b:Entity)
            WHERE (r[0].valid_from IS NULL OR r[0].valid_from <= $anchor)
              AND (r[0].valid_to   IS NULL OR r[0].valid_to   >= $anchor)
            RETURN
                nodes(path)         AS nodes,
                relationships(path) AS rels
            LIMIT 100
            """,
            name=entity_name,
            anchor=anchor.isoformat(),
        )

        node_map: dict[str, dict] = {}
        edges: list[dict] = []

        for record in result:
            for node in record["nodes"]:
                nid = node.element_id
                if nid not in node_map:
                    node_map[nid] = {
                        "id": nid,
                        "name": node.get("name", ""),
                        "type": node.get("type", "Unknown"),
                    }
            for rel in record["rels"]:
                edges.append({
                    "source": rel.start_node.element_id,
                    "target": rel.end_node.element_id,
                    "relation_type": rel.get("relation_type", ""),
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
        MATCH (a:Entity {name: $name})-[r:RELATED_TO {source_doc_id: $doc_id}]->(b:Entity)
        WHERE (r.valid_from IS NULL OR r.valid_from <= $anchor)
          AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
        RETURN
            a.name           AS subject,
            r.relation_type  AS predicate,
            b.name           AS object,
            b.type           AS object_type,
            r.valid_from     AS valid_from,
            r.valid_to       AS valid_to
        """,
        name=entity_name,
        doc_id=doc_id,
        anchor=anchor.isoformat(),
    )
    return [dict(r) for r in result]
