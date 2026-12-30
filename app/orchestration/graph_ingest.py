"""
Graph Ingestion Service
========================

Populates Neo4j from a Unified Evidence Schema JSON (output of Module 1).

Steps:
  1. Create / merge the :Document node (idempotent via MERGE on id)
  2. For each text chunk:
     a. Generate a vector embedding via the local Ollama model
     b. MERGE a :Chunk node with the embedding
     c. Link it to the parent document via [:HAS_CHUNK]
     d. Call the LLM extractor to get triples → MERGE :Entity nodes + edges
     e. Call the LLM claim extractor → MERGE :Claim nodes + [:SUPPORTS]/[:CONTRADICTS]
  3. Compute the initial trust score for the :Document node and store it

Called as a Celery task (``orchestration.ingest_to_graph``) after the
ingestion pipeline marks a file as COMPLETED.
"""

import logging
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date

from app.core.compute_settings import resolve_ollama_target
from app.orchestration.embeddings import get_embeddings_batch
from app.orchestration.extractor import extract_triples_and_claims
from app.orchestration.graph_db import get_session
from app.orchestration.trust_scorer import compute_trust_score

logger = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────────
MAX_CHUNKS = 15          # Reasonable cap to avoid long LLM processing times

# ── Source-type mapping ───────────────────────────────────────────────────────
# Maps MIME types / file categories to the trust-scorer source_type vocabulary.
MIME_TO_SOURCE_TYPE: dict[str, str] = {
    "application/pdf": "leaked_doc",
    "image/jpeg": "leaked_doc",
    "image/png": "leaked_doc",
    "audio/mpeg": "audio_transcript",
    "audio/mp4": "audio_transcript",
    "video/mp4": "audio_transcript",
    "text/html": "press_report",
    "text/plain": "press_report",
}
_DEFAULT_SOURCE_TYPE = "press_release"


def _infer_source_type(mime: str, file_type: str) -> str:
    return MIME_TO_SOURCE_TYPE.get(mime, _DEFAULT_SOURCE_TYPE)


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except (ValueError, TypeError):
        return None


# ── Neo4j write helpers ───────────────────────────────────────────────────────

def _upsert_document(session, doc: dict, source_type: str, trust_score: float):
    """MERGE a :Document node — safe to call multiple times (idempotent)."""
    pub_date = _parse_date(doc.get("metadata", {}).get("creation_date"))
    session.run(
        """
        MERGE (d:Document {id: $id})
        ON CREATE SET
            d.title            = $title,
            d.source_type      = $source_type,
            d.author_credibility = $author_credibility,
            d.publication_date = $publication_date,
            d.ingestion_date   = $ingestion_date,
            d.original_file_hash = $file_hash,
            d.trust_score      = $trust_score
        ON MATCH SET
            d.trust_score      = $trust_score
        """,
        id=doc["evidence_id"],
        title=doc.get("file_name", "Unknown"),
        source_type=source_type,
        author_credibility=0.5,        # default; can be overridden via CredibilityOverride
        publication_date=pub_date.isoformat() if pub_date else None,
        ingestion_date=date.today().isoformat(),
        file_hash=doc.get("original_file_hash", ""),
        trust_score=trust_score,
    )


def _upsert_entity(session, name: str, entity_type: str) -> str:
    """MERGE an :Entity node and return its id."""
    # Use a deterministic ID so the same entity is not duplicated
    entity_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{name.lower()}::{entity_type.lower()}"))
    session.run(
        """
        MERGE (e:Entity {id: $id})
        ON CREATE SET e.name = $name, e.type = $type
        """,
        id=entity_id,
        name=name,
        type=entity_type,
    )
    return entity_id


def _create_mentions_edge(session, doc_id: str, entity_id: str, confidence: float):
    session.run(
        """
        MATCH (d:Document {id: $doc_id})
        MATCH (e:Entity {id: $entity_id})
        MERGE (d)-[r:MENTIONS {entity_id: $entity_id}]->(e)
        ON CREATE SET r.confidence = $confidence
        ON MATCH SET  r.confidence = CASE WHEN r.confidence < $confidence
                                          THEN $confidence
                                          ELSE r.confidence END
        """,
        doc_id=doc_id,
        entity_id=entity_id,
        confidence=confidence,
    )


def _create_related_to_edge(
    session,
    subject_id: str,
    object_id: str,
    relation_type: str,
    valid_from: date | None,
    valid_to: date | None,
    source_doc_id: str,
):
    session.run(
        """
        MATCH (a:Entity {id: $subject_id})
        MATCH (b:Entity {id: $object_id})
        MERGE (a)-[r:RELATED_TO {
            relation_type: $relation_type,
            source_doc_id: $source_doc_id
        }]->(b)
        ON CREATE SET
            r.valid_from = $valid_from,
            r.valid_to   = $valid_to,
            r.weight     = 1.0
        ON MATCH SET
            r.weight = r.weight + 0.1
        """,
        subject_id=subject_id,
        object_id=object_id,
        relation_type=relation_type,
        valid_from=valid_from.isoformat() if valid_from else None,
        valid_to=valid_to.isoformat() if valid_to else None,
        source_doc_id=source_doc_id,
    )


def _upsert_chunk(session, chunk_id: str, doc_id: str, text: str, embedding: list[float]):
    """MERGE a :Chunk node with its vector embedding and link to the parent Document."""
    session.run(
        """
        MERGE (ch:Chunk {id: $chunk_id})
        ON CREATE SET
            ch.text      = $text,
            ch.embedding = $embedding
        ON MATCH SET
            ch.text      = $text,
            ch.embedding = $embedding
        """,
        chunk_id=chunk_id,
        text=text,
        embedding=embedding,
    )
    # Link chunk to parent document
    session.run(
        """
        MATCH (d:Document {id: $doc_id})
        MATCH (ch:Chunk {id: $chunk_id})
        MERGE (d)-[:HAS_CHUNK]->(ch)
        """,
        doc_id=doc_id,
        chunk_id=chunk_id,
    )


def _upsert_claim(session, claim_text: str, doc_id: str, status: str):
    """MERGE a :Claim node and create a [:SUPPORTS] or [:CONTRADICTS] edge from the Document."""
    claim_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, claim_text.lower().strip()))
    session.run(
        """
        MERGE (c:Claim {id: $claim_id})
        ON CREATE SET
            c.text   = $claim_text,
            c.status = 'UNVERIFIED'
        """,
        claim_id=claim_id,
        claim_text=claim_text,
    )
    # Create the directional evidence edge
    rel_type = "SUPPORTS" if status == "SUPPORTS" else "CONTRADICTS"
    session.run(
        f"""
        MATCH (d:Document {{id: $doc_id}})
        MATCH (c:Claim {{id: $claim_id}})
        MERGE (d)-[r:{rel_type}]->(c)
        ON CREATE SET r.created = date()
        """,
        doc_id=doc_id,
        claim_id=claim_id,
    )
    return claim_id


def _count_corroborating_docs(session, entity_names: list[str]) -> int:
    """Count how many other documents MENTION any of the given entities."""
    if not entity_names:
        return 0
    result = session.run(
        """
        MATCH (e:Entity)-[:MENTIONS]-(:Document)
        WHERE e.name IN $names
        RETURN count(DISTINCT e) AS cnt
        """,
        names=entity_names,
    )
    record = result.single()
    return record["cnt"] if record else 0


# ── Main ingestion entry point ────────────────────────────────────────────────

def ingest_document_to_graph(unified_json: dict, progress_callback=None) -> dict:
    """Populate Neo4j from a single Unified Evidence Schema document.

    Args:
        unified_json: The parsed JSON from Module 1 (schema_builder output).

    Returns:
        Summary dict with counts of nodes and edges created.
    """
    doc_id = unified_json["evidence_id"]
    mime = unified_json.get("source_mime_type", "")
    file_type = unified_json.get("file_type", "")
    source_type = _infer_source_type(mime, file_type)

    pub_date_str = unified_json.get("metadata", {}).get("creation_date")
    pub_date = _parse_date(pub_date_str) or date.today()

    logger.info("Ingesting document %s (source_type=%s) into Neo4j", doc_id, source_type)

    # ── Collect text chunks (use pre-built chunks; only fall back to content if none) ──
    chunks: list[str] = []
    for chunk in unified_json.get("chunks", []):
        if isinstance(chunk, dict):
            chunks.append(chunk.get("text", "")[:3000])
        elif isinstance(chunk, str):
            chunks.append(chunk[:3000])
    if not chunks and unified_json.get("content"):
        chunks.append(unified_json["content"][:4000])

    # Cap at MAX_CHUNKS to prevent very long processing times
    chunks = chunks[:MAX_CHUNKS]

    # ── Extract triples and claims in parallel (2 chunks at a time) ──────────
    _url, active_llm, active_embed, _hdrs, _use_colab = resolve_ollama_target()
    all_triples = []
    all_claims = []
    non_empty_chunks = [c for c in chunks if c and c.strip()]
    total_chunks = max(len(non_empty_chunks), 1)

    if progress_callback:
        progress_callback(step=f"LLM extraction 0/{total_chunks} ({active_llm})...", progress=5)

    completed_chunks = 0
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(extract_triples_and_claims, chunk_text) for chunk_text in non_empty_chunks]
        for fut in as_completed(futures):
            triples, claims = fut.result()
            all_triples.extend(triples)
            all_claims.extend(claims)
            completed_chunks += 1
            if progress_callback:
                pct = 5 + int((completed_chunks / total_chunks) * 65)
                progress_callback(
                    step=f"LLM extraction {completed_chunks}/{total_chunks} ({active_llm})...",
                    progress=pct,
                )

    # ── Batch-embed all chunks in 1 single HTTP call ──────────────────────────
    if progress_callback:
        progress_callback(step=f"Embedding {len(non_empty_chunks)} chunk(s) ({active_embed})...", progress=78)
    chunk_embeddings: list[list[float]] = []
    if non_empty_chunks:
        try:
            chunk_embeddings = get_embeddings_batch(non_empty_chunks)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Batch embedding failed for %s — skipping embeddings: %s", doc_id, exc)

    # Collect all entity names seen in this doc for corroboration lookup
    entity_names = list({
        name
        for t in all_triples
        for name in (t["subject"], t["object"])
        if name
    })

    stats = {"entities": 0, "mentions": 0, "relations": 0, "chunks": 0, "claims": 0}

    if progress_callback:
        progress_callback(
            step=f"Writing {len(entity_names)} entities & {len(all_claims)} claims to Neo4j...",
            progress=90,
        )

    with get_session() as session:
        corroboration_count = _count_corroborating_docs(session, entity_names)
        trust_score = compute_trust_score(
            source_type=source_type,
            document_date=pub_date,
            corroboration_count=corroboration_count,
            has_conflict=False,
            investigation_date=None,
        )
        _upsert_document(session, unified_json, source_type, trust_score)

        # ── Write chunks with batched embeddings ──────────────────────────────
        for idx, (chunk_text, embedding) in enumerate(zip(non_empty_chunks, chunk_embeddings)):
            chunk_id = f"{doc_id}::chunk::{idx}"
            _upsert_chunk(session, chunk_id, doc_id, chunk_text, embedding)
            stats["chunks"] += 1

        # ── Write entities and relationship edges ─────────────────────────────
        for triple in all_triples:
            subj_id = _upsert_entity(session, triple["subject"], triple["subject_type"])
            obj_id = _upsert_entity(session, triple["object"], triple["object_type"])

            _create_mentions_edge(session, doc_id, subj_id, confidence=0.9)
            _create_mentions_edge(session, doc_id, obj_id, confidence=0.9)

            _create_related_to_edge(
                session,
                subject_id=subj_id,
                object_id=obj_id,
                relation_type=triple["predicate"],
                valid_from=triple["valid_from"],
                valid_to=triple["valid_to"],
                source_doc_id=doc_id,
            )
            stats["entities"] += 2
            stats["mentions"] += 2
            stats["relations"] += 1

        # ── Write claims and evidence edges ───────────────────────────────────
        for claim in all_claims:
            _upsert_claim(session, claim["claim_text"], doc_id, claim["status"])
            stats["claims"] += 1

    logger.info(
        "Graph ingestion complete for %s — entities=%d relations=%d chunks=%d claims=%d trust=%.3f",
        doc_id, stats["entities"] // 2, stats["relations"],
        stats["chunks"], stats["claims"], trust_score,
    )
    return {
        "evidence_id": doc_id,
        "trust_score": trust_score,
        "source_type": source_type,
        **stats,
    }
