"""
Evidence Retriever & Journalist Dossier Queries
================================================

Powers:
  1. Categorized Investigation Directory (People, Orgs, Locations, Assets, Claims, Documents)
  2. Per-File Case Dossier (entities grouped by type with cross-file counts,
     X —[VERB]→ Y relations, detected X → Y → Z chains, claims with source passage previews)
  3. Cross-File Entity Dossier (bidirectional relations with real verbs, 2-hop chains,
     related claims, ranked evidence documents, and claim confidence)
  4. Claim Provenance & Verification (LLM claim + verbatim quote or automatic highlighted
     passage match from parent chunks, supporting/contradicting docs, and Neo4j verification update)
  5. Focused Ego-Graph & Hybrid Evidence Retrieval (all scoped by optional investigation_id)
"""

import logging
import re
import unicodedata
from datetime import date, datetime, timezone
from typing import Any

from app.orchestration.embeddings import get_embedding
from app.orchestration.extractor import is_junk_entity
from app.orchestration.graph_db import get_session
from app.orchestration.trust_scorer import compute_claim_confidence, compute_trust_score

logger = logging.getLogger(__name__)

_VALID_CLAIM_STATUSES = {"UNVERIFIED", "VERIFIED", "DISPUTED"}

# Common English + Romanian stopwords ignored during fallback passage matching
_STOPWORDS: frozenset[str] = frozenset({
    "the", "and", "for", "that", "with", "from", "this", "was", "were", "are", "has",
    "have", "had", "been", "not", "but", "into", "over", "about", "after", "before",
    "between", "under", "their", "they", "them", "its", "his", "her", "who", "which",
    "sau", "din", "pentru", "care", "este", "sunt", "fost", "prin", "catre", "asupra",
    "dupa", "intre", "mai", "mult", "fara", "doar", "unei", "unui", "unor", "cele",
    "cel", "cea", "ale", "lor", "dar", "insa", "daca", "unde", "cand", "cum", "despre",
})


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def _tokenize_for_match(text: str) -> set[str]:
    cleaned = _strip_accents(text).lower()
    raw_tokens = re.findall(r"[a-z0-9]+", cleaned)
    return {t for t in raw_tokens if (len(t) >= 3 or t.isdigit()) and t not in _STOPWORDS}


def _split_sentences(text: str) -> list[str]:
    if not text:
        return []
    parts = re.split(r"(?<=[.!?])\s+|\n{1,}", text.strip())
    return [p.strip() for p in parts if p and len(p.strip()) >= 8]


def _find_best_source_passage(claim_text: str, chunks: list[dict]) -> dict[str, Any] | None:
    """Rank a document's chunks/sentences to locate the exact source text for an existing claim."""
    if not chunks:
        return None
    claim_tokens = _tokenize_for_match(claim_text)
    if not claim_tokens:
        first = chunks[0]
        txt = first.get("text") or ""
        return {
            "chunk_id": first.get("chunk_id"),
            "chunk_index": first.get("chunk_index", 0),
            "chunk_text": txt,
            "quote": txt[:320].strip(),
            "match_mode": "MATCHED_PASSAGE",
            "match_score": 0.0,
        }

    # Numeric tokens (dates, amounts, percentages, dilutions) carry high investigative signal
    claim_nums = {t for t in claim_tokens if any(ch.isdigit() for ch in t)}

    best: dict[str, Any] | None = None
    best_score = -1.0

    for idx, ch in enumerate(chunks):
        chunk_text = ch.get("text") or ""
        if not chunk_text.strip():
            continue
        sentences = _split_sentences(chunk_text)
        if not sentences:
            sentences = [chunk_text.strip()]

        # Score single sentences and adjacent 2-sentence windows
        candidates: list[str] = list(sentences)
        for i in range(len(sentences) - 1):
            candidates.append(f"{sentences[i]} {sentences[i + 1]}")

        for cand in candidates:
            cand_tokens = _tokenize_for_match(cand)
            if not cand_tokens:
                continue
            overlap = claim_tokens & cand_tokens
            if not overlap:
                continue
            recall = len(overlap) / max(len(claim_tokens), 1)
            precision = len(overlap) / max(len(cand_tokens), 1)
            num_bonus = 0.25 * (len(claim_nums & cand_tokens) / max(len(claim_nums), 1)) if claim_nums else 0.0
            # Favor crisp 1-2 sentence quotes over huge paragraphs
            length_penalty = 0.05 if len(cand) > 500 else 0.0
            score = (0.72 * recall) + (0.28 * precision) + num_bonus - length_penalty
            if score > best_score:
                best_score = score
                best = {
                    "chunk_id": ch.get("chunk_id"),
                    "chunk_index": ch.get("chunk_index") if ch.get("chunk_index") is not None else idx,
                    "chunk_text": chunk_text,
                    "quote": cand[:600].strip(),
                    "match_mode": "MATCHED_PASSAGE",
                    "match_score": round(max(score, 0.0), 3),
                }

    if best is None:
        first = chunks[0]
        txt = first.get("text") or ""
        return {
            "chunk_id": first.get("chunk_id"),
            "chunk_index": first.get("chunk_index", 0),
            "chunk_text": txt,
            "quote": txt[:320].strip(),
            "match_mode": "MATCHED_PASSAGE",
            "match_score": 0.0,
        }
    return best


def _doc_scope_clause(alias: str, investigation_id: str | None) -> tuple[str, dict[str, Any]]:
    """Build a Cypher WHERE fragment and params dict for scoping :Document nodes."""
    if not investigation_id:
        return "TRUE", {}
    cleaned = investigation_id.strip()
    if not cleaned or cleaned.lower() == "all":
        return "TRUE", {}
    if cleaned.lower() == "unassigned":
        return f"{alias}.investigation_id IS NULL", {}
    return f"{alias}.investigation_id = $investigation_id", {"investigation_id": cleaned}


def _normalize_entity_type(raw_type: str | None) -> str:
    t = (raw_type or "").strip().lower()
    if t in ("person", "people", "individual"):
        return "Person"
    if t in ("organization", "organisation", "institution", "company", "agency", "org"):
        return "Organization"
    if t in ("location", "place", "city", "country", "address"):
        return "Location"
    if t in ("asset", "product", "contract", "money", "document", "account", "property"):
        return "Asset"
    return "Other"


def _build_chains(
    relations: list[dict[str, Any]],
    anchor_lower: str | None = None,
    limit: int = 12,
) -> list[dict[str, Any]]:
    """Detect clean 2-hop X —[rel1]→ Y —[rel2]→ Z chains from a set of triples."""
    by_subject: dict[str, list[dict[str, Any]]] = {}
    for rel in relations:
        s = (rel.get("subject") or "").strip()
        o = (rel.get("object") or "").strip()
        if not s or not o or s.lower() == o.lower():
            continue
        by_subject.setdefault(s.lower(), []).append(rel)

    chains: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str, str, str]] = set()

    for r1 in relations:
        x = (r1.get("subject") or "").strip()
        y = (r1.get("object") or "").strip()
        if not x or not y or x.lower() == y.lower():
            continue
        for r2 in by_subject.get(y.lower(), []):
            z = (r2.get("object") or "").strip()
            if not z or z.lower() in (x.lower(), y.lower()):
                continue
            if anchor_lower:
                if anchor_lower not in (x.lower(), y.lower(), z.lower()):
                    continue
            key = (x.lower(), r1["predicate"], y.lower(), r2["predicate"], z.lower())
            if key in seen:
                continue
            seen.add(key)
            doc_ids = []
            doc_titles = []
            for r in (r1, r2):
                did = r.get("source_doc_id")
                dtitle = r.get("source_doc_title")
                if did and did not in doc_ids:
                    doc_ids.append(did)
                if dtitle and dtitle not in doc_titles:
                    doc_titles.append(dtitle)
            chains.append({
                "x": x,
                "x_type": r1.get("subject_type") or "Other",
                "rel1": r1["predicate"],
                "y": y,
                "y_type": r1.get("object_type") or r2.get("subject_type") or "Other",
                "rel2": r2["predicate"],
                "z": z,
                "z_type": r2.get("object_type") or "Other",
                "source_doc_ids": doc_ids,
                "source_doc_titles": doc_titles,
            })
            if len(chains) >= limit:
                return chains
    return chains


# ── 1. Categorized Investigation Directory ───────────────────────────────────

def retrieve_directory(investigation_id: str | None = None) -> dict[str, Any]:
    """Return browsable People, Orgs, Locations, Assets, Claims, and Documents."""
    doc_where, scope_params = _doc_scope_clause("d", investigation_id)

    with get_session() as session:
        # Documents with per-file entity/relation/claim/chunk counts
        docs_res = session.run(
            f"""
            MATCH (d:Document)
            WHERE {doc_where}
            OPTIONAL MATCH (d)-[:MENTIONS]->(e:Entity)
              WHERE e.name IS NOT NULL
            WITH d, collect(DISTINCT e) AS raw_entities
            OPTIONAL MATCH (d)-[:SUPPORTS|CONTRADICTS]->(c:Claim)
            WITH d, raw_entities, count(DISTINCT c) AS claim_count
            OPTIONAL MATCH (d)-[:HAS_CHUNK]->(ch:Chunk)
            WITH d, raw_entities, claim_count, count(DISTINCT ch) AS chunk_count
            OPTIONAL MATCH ()-[r:RELATED_TO {{source_doc_id: d.id}}]->()
            RETURN
                d.id                AS doc_id,
                d.title             AS title,
                d.source_type       AS source_type,
                d.publication_date  AS publication_date,
                d.trust_score       AS trust_score,
                d.original_file_hash AS file_hash,
                d.investigation_id  AS investigation_id,
                [e IN raw_entities | e.name] AS entity_names,
                claim_count,
                chunk_count,
                count(r)            AS relation_count
            ORDER BY toLower(coalesce(d.title, '')) ASC
            """,
            **scope_params,
        )
        documents = []
        scoped_doc_ids: list[str] = []
        for r in docs_res:
            doc_id = r["doc_id"]
            scoped_doc_ids.append(doc_id)
            clean_ent_names = [n for n in (r["entity_names"] or []) if not is_junk_entity(n)]
            documents.append({
                "doc_id": doc_id,
                "title": r["title"] or "Untitled Document",
                "source_type": r["source_type"] or "document",
                "publication_date": r["publication_date"],
                "trust_score": round(float(r["trust_score"]), 3) if r["trust_score"] is not None else None,
                "file_hash": r["file_hash"],
                "investigation_id": r["investigation_id"],
                "entity_count": len(clean_ent_names),
                "relation_count": int(r["relation_count"] or 0),
                "claim_count": int(r["claim_count"] or 0),
                "chunk_count": int(r["chunk_count"] or 0),
            })

        if not scoped_doc_ids:
            return {
                "investigation_id": investigation_id,
                "counts": {
                    "people": 0, "organizations": 0, "locations": 0,
                    "assets": 0, "other": 0, "claims": 0, "documents": 0,
                },
                "people": [],
                "organizations": [],
                "locations": [],
                "assets": [],
                "other": [],
                "claims": [],
                "documents": [],
            }

        # Entities mentioned in scoped documents with doc & relation counts
        ent_res = session.run(
            """
            MATCH (d:Document)-[:MENTIONS]->(e:Entity)
            WHERE d.id IN $doc_ids
            WITH e, count(DISTINCT d) AS doc_count
            OPTIONAL MATCH (e)-[r:RELATED_TO]-()
              WHERE r.source_doc_id IN $doc_ids
            RETURN
                e.id     AS id,
                e.name   AS name,
                e.type   AS raw_type,
                doc_count,
                count(DISTINCT r) AS relation_count
            ORDER BY (doc_count * 2 + count(DISTINCT r)) DESC, toLower(coalesce(e.name, '')) ASC
            """,
            doc_ids=scoped_doc_ids,
        )

        buckets: dict[str, list[dict[str, Any]]] = {
            "Person": [],
            "Organization": [],
            "Location": [],
            "Asset": [],
            "Other": [],
        }
        for r in ent_res:
            name = (r["name"] or "").strip()
            if is_junk_entity(name):
                continue
            etype = _normalize_entity_type(r["raw_type"])
            buckets[etype].append({
                "id": r["id"],
                "name": name,
                "entity_type": etype,
                "doc_count": int(r["doc_count"] or 0),
                "relation_count": int(r["relation_count"] or 0),
            })

        # Claims linked to scoped documents
        claim_res = session.run(
            """
            MATCH (d:Document)-[r:SUPPORTS|CONTRADICTS]->(c:Claim)
            WHERE d.id IN $doc_ids
            OPTIONAL MATCH (c)-[ef:EXTRACTED_FROM]->(:Chunk)
              WHERE ef.doc_id IN $doc_ids AND ef.quote IS NOT NULL AND ef.quote <> ''
            WITH c,
                 collect(DISTINCT {doc_id: d.id, title: d.title, rel: type(r)}) AS doc_links,
                 count(DISTINCT ef) > 0 AS has_exact_quote
            RETURN
                c.id                AS claim_id,
                c.text              AS claim_text,
                coalesce(c.status, 'UNVERIFIED') AS status,
                c.verification_note AS verification_note,
                doc_links,
                has_exact_quote
            ORDER BY size(doc_links) DESC, toLower(coalesce(c.text, '')) ASC
            """,
            doc_ids=scoped_doc_ids,
        )
        claims = []
        for r in claim_res:
            doc_links = r["doc_links"] or []
            support_cnt = sum(1 for dl in doc_links if dl.get("rel") == "SUPPORTS")
            contradict_cnt = sum(1 for dl in doc_links if dl.get("rel") == "CONTRADICTS")
            primary = doc_links[0] if doc_links else {}
            claims.append({
                "claim_id": r["claim_id"],
                "claim_text": r["claim_text"] or "",
                "status": r["status"] or "UNVERIFIED",
                "verification_note": r["verification_note"],
                "doc_count": len(doc_links),
                "support_count": support_cnt,
                "contradict_count": contradict_cnt,
                "primary_doc_id": primary.get("doc_id"),
                "primary_doc_title": primary.get("title"),
                "has_exact_quote": bool(r["has_exact_quote"]),
            })

        return {
            "investigation_id": investigation_id,
            "counts": {
                "people": len(buckets["Person"]),
                "organizations": len(buckets["Organization"]),
                "locations": len(buckets["Location"]),
                "assets": len(buckets["Asset"]),
                "other": len(buckets["Other"]),
                "claims": len(claims),
                "documents": len(documents),
            },
            "people": buckets["Person"],
            "organizations": buckets["Organization"],
            "locations": buckets["Location"],
            "assets": buckets["Asset"],
            "other": buckets["Other"],
            "claims": claims,
            "documents": documents,
        }


# ── 2. Per-File Case Dossier ──────────────────────────────────────────────────

def retrieve_document_dossier(
    doc_id: str,
    investigation_id: str | None = None,
) -> dict[str, Any]:
    """Return full per-file breakdown: categorized entities, X—[VERB]→Y, X→Y→Z chains, claims."""
    other_where, scope_params = _doc_scope_clause("other", investigation_id)

    with get_session() as session:
        doc_rec = session.run(
            """
            MATCH (d:Document {id: $doc_id})
            RETURN
                d.id                 AS doc_id,
                d.title              AS title,
                d.source_type        AS source_type,
                d.publication_date   AS publication_date,
                d.ingestion_date     AS ingestion_date,
                d.trust_score        AS trust_score,
                d.original_file_hash AS file_hash,
                d.investigation_id   AS investigation_id
            """,
            doc_id=doc_id,
        ).single()

        if not doc_rec:
            return {
                "found": False,
                "doc_id": doc_id,
                "document": None,
                "entities_by_type": {"Person": [], "Organization": [], "Location": [], "Asset": [], "Other": []},
                "entities": [],
                "relations": [],
                "chains": [],
                "claims": [],
                "chunks": [],
                "counts": {"entities": 0, "relations": 0, "chains": 0, "claims": 0, "chunks": 0},
            }

        # Chunks for this document
        chunk_rows = session.run(
            """
            MATCH (d:Document {id: $doc_id})-[:HAS_CHUNK]->(ch:Chunk)
            RETURN ch.id AS chunk_id, ch.text AS text, ch.chunk_index AS chunk_index
            ORDER BY coalesce(ch.chunk_index, 0) ASC, ch.id ASC
            """,
            doc_id=doc_id,
        )
        chunks = [dict(r) for r in chunk_rows]
        chunk_by_id = {c["chunk_id"]: c for c in chunks}

        # Entities mentioned in this document + cross-file mention count
        ent_rows = session.run(
            f"""
            MATCH (d:Document {{id: $doc_id}})-[:MENTIONS]->(e:Entity)
            OPTIONAL MATCH (other:Document)-[:MENTIONS]->(e)
              WHERE other.id <> $doc_id AND {other_where}
            RETURN
                e.id   AS id,
                e.name AS name,
                e.type AS raw_type,
                count(DISTINCT other) AS other_doc_count
            ORDER BY count(DISTINCT other) DESC, toLower(coalesce(e.name, '')) ASC
            """,
            doc_id=doc_id,
            **scope_params,
        )
        entities_by_type: dict[str, list[dict[str, Any]]] = {
            "Person": [],
            "Organization": [],
            "Location": [],
            "Asset": [],
            "Other": [],
        }
        flat_entities: list[dict[str, Any]] = []
        for r in ent_rows:
            name = (r["name"] or "").strip()
            if is_junk_entity(name):
                continue
            etype = _normalize_entity_type(r["raw_type"])
            item = {
                "id": r["id"],
                "name": name,
                "entity_type": etype,
                "other_doc_count": int(r["other_doc_count"] or 0),
                "total_doc_count": 1 + int(r["other_doc_count"] or 0),
            }
            entities_by_type[etype].append(item)
            flat_entities.append(item)

        # Relationships asserted by this document (real relation_type verbs!)
        rel_rows = session.run(
            """
            MATCH (a:Entity)-[r:RELATED_TO {source_doc_id: $doc_id}]->(b:Entity)
            RETURN
                a.id            AS subject_id,
                a.name          AS subject,
                a.type          AS subject_type,
                r.relation_type AS predicate,
                b.id            AS object_id,
                b.name          AS object,
                b.type          AS object_type,
                r.valid_from    AS valid_from,
                r.valid_to      AS valid_to,
                r.weight        AS weight
            ORDER BY toLower(coalesce(a.name, '')) ASC, r.relation_type ASC
            """,
            doc_id=doc_id,
        )
        doc_title = doc_rec["title"] or "Untitled Document"
        relations = []
        for r in rel_rows:
            subj = (r["subject"] or "").strip()
            obj = (r["object"] or "").strip()
            if is_junk_entity(subj) or is_junk_entity(obj):
                continue
            relations.append({
                "subject_id": r["subject_id"],
                "subject": subj,
                "subject_type": _normalize_entity_type(r["subject_type"]),
                "predicate": (r["predicate"] or "RELATED_TO").strip().upper(),
                "object_id": r["object_id"],
                "object": obj,
                "object_type": _normalize_entity_type(r["object_type"]),
                "valid_from": r["valid_from"],
                "valid_to": r["valid_to"],
                "weight": float(r["weight"] or 1.0),
                "source_doc_id": doc_id,
                "source_doc_title": doc_title,
            })

        chains = _build_chains(relations, limit=15)

        # Claims linked to this document with exact quote or fallback passage preview
        claim_rows = session.run(
            f"""
            MATCH (d:Document {{id: $doc_id}})-[r:SUPPORTS|CONTRADICTS]->(c:Claim)
            OPTIONAL MATCH (c)-[ef:EXTRACTED_FROM {{doc_id: $doc_id}}]->(ch:Chunk)
            OPTIONAL MATCH (other:Document)-[or2:SUPPORTS|CONTRADICTS]->(c)
              WHERE other.id <> $doc_id AND {other_where}
            RETURN
                c.id                AS claim_id,
                c.text              AS claim_text,
                coalesce(c.status, 'UNVERIFIED') AS status,
                c.verification_note AS verification_note,
                type(r)             AS relationship,
                ef.quote            AS exact_quote,
                ch.id               AS exact_chunk_id,
                ch.chunk_index      AS exact_chunk_index,
                count(DISTINCT other) AS other_doc_count
            ORDER BY toLower(coalesce(c.text, '')) ASC
            """,
            doc_id=doc_id,
            **scope_params,
        )
        claims = []
        for r in claim_rows:
            ctext = r["claim_text"] or ""
            exact_quote = (r["exact_quote"] or "").strip()
            exact_cid = r["exact_chunk_id"]
            if exact_quote:
                source_preview = exact_quote
                match_mode = "EXACT_QUOTE"
                chunk_id = exact_cid
            elif exact_cid and exact_cid in chunk_by_id:
                matched = _find_best_source_passage(ctext, [chunk_by_id[exact_cid]])
                source_preview = matched["quote"] if matched else ""
                match_mode = "MATCHED_PASSAGE"
                chunk_id = exact_cid
            else:
                matched = _find_best_source_passage(ctext, chunks)
                source_preview = matched["quote"] if matched else ""
                match_mode = "MATCHED_PASSAGE"
                chunk_id = matched["chunk_id"] if matched else None

            claims.append({
                "claim_id": r["claim_id"],
                "claim_text": ctext,
                "status": r["status"] or "UNVERIFIED",
                "verification_note": r["verification_note"],
                "relationship": r["relationship"],
                "source_preview": source_preview,
                "match_mode": match_mode,
                "chunk_id": chunk_id,
                "other_doc_count": int(r["other_doc_count"] or 0),
            })

        return {
            "found": True,
            "doc_id": doc_id,
            "document": {
                "doc_id": doc_rec["doc_id"],
                "title": doc_title,
                "source_type": doc_rec["source_type"] or "document",
                "publication_date": doc_rec["publication_date"],
                "ingestion_date": doc_rec["ingestion_date"],
                "trust_score": round(float(doc_rec["trust_score"]), 3) if doc_rec["trust_score"] is not None else None,
                "file_hash": doc_rec["file_hash"],
                "investigation_id": doc_rec["investigation_id"],
            },
            "entities_by_type": entities_by_type,
            "entities": flat_entities,
            "relations": relations,
            "chains": chains,
            "claims": claims,
            "chunks": chunks,
            "counts": {
                "entities": len(flat_entities),
                "relations": len(relations),
                "chains": len(chains),
                "claims": len(claims),
                "chunks": len(chunks),
            },
        }


# ── 3. Cross-File Entity Dossier (Orchestrator Structured View) ──────────────

def retrieve_entity_dossier(
    entity_name: str,
    investigation_date: date | None = None,
    min_trust_threshold: float = 0.0,
    investigation_id: str | None = None,
) -> dict[str, Any]:
    """Return structured cross-file dossier for an entity (relations, chains, claims, docs)."""
    anchor = investigation_date or date.today()
    query_lower = entity_name.strip().lower()
    doc_where, scope_params = _doc_scope_clause("d", investigation_id)

    with get_session() as session:
        # Resolve target entity (exact match first, then CONTAINS)
        ent_rows = list(session.run(
            f"""
            MATCH (d:Document)-[:MENTIONS]->(e:Entity)
            WHERE {doc_where} AND toLower(e.name) = $q
            RETURN e.id AS id, e.name AS name, e.type AS raw_type, count(DISTINCT d) AS doc_count
            ORDER BY doc_count DESC
            LIMIT 5
            """,
            q=query_lower,
            **scope_params,
        ))
        if not ent_rows:
            ent_rows = list(session.run(
                f"""
                MATCH (d:Document)-[:MENTIONS]->(e:Entity)
                WHERE {doc_where} AND toLower(e.name) CONTAINS $q
                RETURN e.id AS id, e.name AS name, e.type AS raw_type, count(DISTINCT d) AS doc_count
                ORDER BY doc_count DESC
                LIMIT 5
                """,
                q=query_lower,
                **scope_params,
            ))

        matched_ids = [r["id"] for r in ent_rows if not is_junk_entity(r["name"])]
        primary_ent = ent_rows[0] if ent_rows else None
        canonical_name = primary_ent["name"] if primary_ent else entity_name.strip()
        canonical_type = _normalize_entity_type(primary_ent["raw_type"]) if primary_ent else "Other"

        # Scoped documents mentioning matched entities
        doc_rows = list(session.run(
            f"""
            MATCH (d:Document)-[:MENTIONS]->(e:Entity)
            WHERE {doc_where}
              AND e.id IN $ent_ids
              AND (d.publication_date IS NULL OR d.publication_date <= $anchor)
            RETURN DISTINCT
                d.id                 AS doc_id,
                d.title              AS title,
                d.source_type        AS source_type,
                d.publication_date   AS publication_date,
                d.original_file_hash AS file_hash,
                d.trust_score        AS stored_trust_score
            """,
            ent_ids=matched_ids,
            anchor=anchor.isoformat(),
            **scope_params,
        )) if matched_ids else []

        scoped_doc_ids = [r["doc_id"] for r in doc_rows]
        doc_title_map = {r["doc_id"]: (r["title"] or "Untitled Document") for r in doc_rows}

        # Score each source document
        evidence_docs = []
        for rec in doc_rows:
            did = rec["doc_id"]
            pub_str = rec.get("publication_date")
            pub_date = date.fromisoformat(pub_str[:10]) if pub_str else date.today()
            corroboration = _get_corroboration_count(session, did, investigation_id=investigation_id)
            has_conflict = _check_for_conflict(session, did, investigation_id=investigation_id)
            t_score = compute_trust_score(
                source_type=rec.get("source_type", "press_release"),
                document_date=pub_date,
                corroboration_count=corroboration,
                has_conflict=has_conflict,
                investigation_date=anchor,
            )
            if t_score < min_trust_threshold:
                continue
            evidence_docs.append({
                "doc_id": did,
                "title": rec.get("title") or "Untitled Document",
                "source_type": rec.get("source_type") or "document",
                "publication_date": pub_str,
                "file_hash": rec.get("file_hash"),
                "trust_score": t_score,
                "corroboration_count": corroboration,
                "has_conflict": has_conflict,
                "chunks": _get_document_chunks(session, did, limit=3),
            })

        evidence_docs.sort(key=lambda x: x["trust_score"], reverse=True)
        allowed_doc_ids = [d["doc_id"] for d in evidence_docs]
        claim_confidence = compute_claim_confidence([d["trust_score"] for d in evidence_docs])

        # All scoped doc IDs in this investigation (for 2-hop chains across sibling files)
        all_scope_docs_res = session.run(
            f"MATCH (d:Document) WHERE {doc_where} RETURN d.id AS id, d.title AS title",
            **scope_params,
        )
        all_scope_doc_titles = {r["id"]: (r["title"] or "Untitled Document") for r in all_scope_docs_res}
        all_scope_doc_ids = list(all_scope_doc_titles.keys())

        # Direct bidirectional relations around matched entities
        direct_relations: list[dict[str, Any]] = []
        neighbor_ids: set[str] = set()
        if matched_ids and all_scope_doc_ids:
            rel_rows = session.run(
                """
                MATCH (a:Entity)-[r:RELATED_TO]->(b:Entity)
                WHERE (a.id IN $ent_ids OR b.id IN $ent_ids)
                  AND (r.source_doc_id IS NULL OR r.source_doc_id IN $scope_doc_ids)
                  AND (r.valid_from IS NULL OR r.valid_from <= $anchor)
                  AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
                RETURN
                    a.id            AS subject_id,
                    a.name          AS subject,
                    a.type          AS subject_type,
                    r.relation_type AS predicate,
                    b.id            AS object_id,
                    b.name          AS object,
                    b.type          AS object_type,
                    r.valid_from    AS valid_from,
                    r.valid_to      AS valid_to,
                    r.source_doc_id AS source_doc_id,
                    r.weight        AS weight
                LIMIT 120
                """,
                ent_ids=matched_ids,
                scope_doc_ids=all_scope_doc_ids,
                anchor=anchor.isoformat(),
            )
            for r in rel_rows:
                subj = (r["subject"] or "").strip()
                obj = (r["object"] or "").strip()
                if is_junk_entity(subj) or is_junk_entity(obj):
                    continue
                direction = "outgoing" if r["subject_id"] in matched_ids else "incoming"
                if r["subject_id"] not in matched_ids:
                    neighbor_ids.add(r["subject_id"])
                if r["object_id"] not in matched_ids:
                    neighbor_ids.add(r["object_id"])
                sdid = r["source_doc_id"]
                direct_relations.append({
                    "subject_id": r["subject_id"],
                    "subject": subj,
                    "subject_type": _normalize_entity_type(r["subject_type"]),
                    "predicate": (r["predicate"] or "RELATED_TO").strip().upper(),
                    "object_id": r["object_id"],
                    "object": obj,
                    "object_type": _normalize_entity_type(r["object_type"]),
                    "direction": direction,
                    "valid_from": r["valid_from"],
                    "valid_to": r["valid_to"],
                    "source_doc_id": sdid,
                    "source_doc_title": all_scope_doc_titles.get(sdid) or doc_title_map.get(sdid),
                    "weight": float(r["weight"] or 1.0),
                })

        # Fetch 2nd-hop edges from direct neighbors to build X → Y → Z chains
        all_for_chains = list(direct_relations)
        if neighbor_ids and all_scope_doc_ids:
            hop2_rows = session.run(
                """
                MATCH (a:Entity)-[r:RELATED_TO]->(b:Entity)
                WHERE (a.id IN $nbr_ids OR b.id IN $nbr_ids)
                  AND NOT (a.id IN $ent_ids AND b.id IN $ent_ids)
                  AND (r.source_doc_id IS NULL OR r.source_doc_id IN $scope_doc_ids)
                  AND (r.valid_from IS NULL OR r.valid_from <= $anchor)
                  AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
                RETURN
                    a.id AS subject_id, a.name AS subject, a.type AS subject_type,
                    r.relation_type AS predicate,
                    b.id AS object_id, b.name AS object, b.type AS object_type,
                    r.valid_from AS valid_from, r.valid_to AS valid_to,
                    r.source_doc_id AS source_doc_id
                LIMIT 120
                """,
                nbr_ids=list(neighbor_ids)[:40],
                ent_ids=matched_ids,
                scope_doc_ids=all_scope_doc_ids,
                anchor=anchor.isoformat(),
            )
            for r in hop2_rows:
                subj = (r["subject"] or "").strip()
                obj = (r["object"] or "").strip()
                if is_junk_entity(subj) or is_junk_entity(obj):
                    continue
                sdid = r["source_doc_id"]
                all_for_chains.append({
                    "subject_id": r["subject_id"],
                    "subject": subj,
                    "subject_type": _normalize_entity_type(r["subject_type"]),
                    "predicate": (r["predicate"] or "RELATED_TO").strip().upper(),
                    "object_id": r["object_id"],
                    "object": obj,
                    "object_type": _normalize_entity_type(r["object_type"]),
                    "valid_from": r["valid_from"],
                    "valid_to": r["valid_to"],
                    "source_doc_id": sdid,
                    "source_doc_title": all_scope_doc_titles.get(sdid),
                })

        chains = _build_chains(all_for_chains, anchor_lower=canonical_name.lower(), limit=14)

        # Related claims: via MENTIONS_ENTITY OR text match across documents mentioning this entity
        related_claims: list[dict[str, Any]] = []
        if allowed_doc_ids:
            claim_rows = session.run(
                """
                MATCH (d:Document)-[r:SUPPORTS|CONTRADICTS]->(c:Claim)
                WHERE d.id IN $doc_ids
                OPTIONAL MATCH (c)-[:MENTIONS_ENTITY]->(me:Entity)
                  WHERE me.id IN $ent_ids
                OPTIONAL MATCH (c)-[ef:EXTRACTED_FROM {doc_id: d.id}]->(:Chunk)
                WITH c,
                     collect(DISTINCT {doc_id: d.id, title: d.title, rel: type(r), quote: ef.quote}) AS docs,
                     count(DISTINCT me) > 0 AS direct_link
                RETURN
                    c.id                AS claim_id,
                    c.text              AS claim_text,
                    coalesce(c.status, 'UNVERIFIED') AS status,
                    c.verification_note AS verification_note,
                    docs,
                    direct_link
                """,
                doc_ids=allowed_doc_ids,
                ent_ids=matched_ids,
            )
            name_tokens = _tokenize_for_match(canonical_name)
            norm_canon = _strip_accents(canonical_name).lower()

            scored_claims = []
            for r in claim_rows:
                ctext = r["claim_text"] or ""
                norm_ctext = _strip_accents(ctext).lower()
                is_direct = bool(r["direct_link"]) or (norm_canon and norm_canon in norm_ctext)
                token_overlap = len(name_tokens & _tokenize_for_match(ctext)) if name_tokens else 0
                if not is_direct and token_overlap == 0:
                    continue
                docs = r["docs"] or []
                primary = docs[0] if docs else {}
                scored_claims.append((
                    2 if is_direct else 1,
                    token_overlap,
                    {
                        "claim_id": r["claim_id"],
                        "claim_text": ctext,
                        "status": r["status"] or "UNVERIFIED",
                        "verification_note": r["verification_note"],
                        "relationship": primary.get("rel", "SUPPORTS"),
                        "primary_doc_id": primary.get("doc_id"),
                        "primary_doc_title": primary.get("title"),
                        "doc_count": len(docs),
                        "source_quote": primary.get("quote") or "",
                        "direct_mention": is_direct,
                    },
                ))
            scored_claims.sort(key=lambda x: (x[0], x[1], x[2]["doc_count"]), reverse=True)
            related_claims = [x[2] for x in scored_claims[:40]]

        return {
            "entity": canonical_name,
            "entity_type": canonical_type,
            "investigation_date": anchor.isoformat(),
            "investigation_id": investigation_id,
            "claim_confidence": claim_confidence,
            "counts": {
                "relations": len(direct_relations),
                "chains": len(chains),
                "claims": len(related_claims),
                "documents": len(evidence_docs),
            },
            "relations": direct_relations,
            "chains": chains,
            "claims": related_claims,
            "documents": evidence_docs,
        }


# ── 4. Claim Provenance & Journalist Verification ─────────────────────────────

def retrieve_claim_provenance(
    claim_id: str,
    investigation_id: str | None = None,
) -> dict[str, Any] | None:
    """Return full provenance for a single claim: LLM text, exact quote / matched chunk, docs, entities."""
    doc_where, scope_params = _doc_scope_clause("d", investigation_id)

    with get_session() as session:
        claim_rec = session.run(
            """
            MATCH (c:Claim {id: $claim_id})
            RETURN
                c.id                AS claim_id,
                c.text              AS claim_text,
                coalesce(c.status, 'UNVERIFIED') AS status,
                c.verification_note AS verification_note,
                c.verified_at       AS verified_at
            """,
            claim_id=claim_id,
        ).single()

        if not claim_rec:
            return None

        claim_text = claim_rec["claim_text"] or ""

        # Supporting / contradicting source documents + any exact EXTRACTED_FROM chunk links
        doc_rows = list(session.run(
            f"""
            MATCH (d:Document)-[r:SUPPORTS|CONTRADICTS]->(c:Claim {{id: $claim_id}})
            WHERE {doc_where}
            OPTIONAL MATCH (c)-[ef:EXTRACTED_FROM {{doc_id: d.id}}]->(ech:Chunk)
            RETURN
                d.id                 AS doc_id,
                d.title              AS title,
                d.source_type        AS source_type,
                d.publication_date   AS publication_date,
                d.trust_score        AS trust_score,
                d.original_file_hash AS file_hash,
                type(r)              AS relationship,
                ef.quote             AS exact_quote,
                ech.id               AS exact_chunk_id,
                ech.text             AS exact_chunk_text,
                ech.chunk_index      AS exact_chunk_index
            ORDER BY coalesce(d.trust_score, 0.5) DESC
            """,
            claim_id=claim_id,
            **scope_params,
        ))

        sources = []
        source_doc_ids = []
        for r in doc_rows:
            did = r["doc_id"]
            source_doc_ids.append(did)
            exact_quote = (r["exact_quote"] or "").strip()
            exact_chunk_text = r["exact_chunk_text"]

            if exact_quote and exact_chunk_text:
                passage = {
                    "chunk_id": r["exact_chunk_id"],
                    "chunk_index": r["exact_chunk_index"] or 0,
                    "chunk_text": exact_chunk_text,
                    "quote": exact_quote,
                    "match_mode": "EXACT_QUOTE",
                    "match_score": 1.0,
                }
            else:
                # Fallback: load parent document's chunks and locate best-matching source passage
                doc_chunks = _get_document_chunks_all(session, did)
                if r["exact_chunk_id"] and exact_chunk_text:
                    passage = _find_best_source_passage(
                        claim_text,
                        [{"chunk_id": r["exact_chunk_id"], "chunk_index": r["exact_chunk_index"] or 0, "text": exact_chunk_text}],
                    )
                else:
                    passage = _find_best_source_passage(claim_text, doc_chunks)

            sources.append({
                "doc_id": did,
                "title": r["title"] or "Untitled Document",
                "source_type": r["source_type"] or "document",
                "publication_date": r["publication_date"],
                "trust_score": round(float(r["trust_score"]), 3) if r["trust_score"] is not None else None,
                "file_hash": r["file_hash"],
                "relationship": r["relationship"],
                "passage": passage,
            })

        # Linked entities: explicit MENTIONS_ENTITY + entities from parent docs mentioned in claim_text
        ent_rows = session.run(
            """
            MATCH (c:Claim {id: $claim_id})-[:MENTIONS_ENTITY]->(e:Entity)
            RETURN DISTINCT e.id AS id, e.name AS name, e.type AS raw_type
            """,
            claim_id=claim_id,
        )
        ent_map: dict[str, dict[str, Any]] = {}
        for r in ent_rows:
            name = (r["name"] or "").strip()
            if not is_junk_entity(name):
                ent_map[name.lower()] = {
                    "id": r["id"],
                    "name": name,
                    "entity_type": _normalize_entity_type(r["raw_type"]),
                }

        if source_doc_ids:
            norm_claim = _strip_accents(claim_text).lower()
            doc_ent_rows = session.run(
                """
                MATCH (d:Document)-[:MENTIONS]->(e:Entity)
                WHERE d.id IN $doc_ids
                RETURN DISTINCT e.id AS id, e.name AS name, e.type AS raw_type
                """,
                doc_ids=source_doc_ids,
            )
            for r in doc_ent_rows:
                name = (r["name"] or "").strip()
                if is_junk_entity(name) or name.lower() in ent_map:
                    continue
                if _strip_accents(name).lower() in norm_claim:
                    ent_map[name.lower()] = {
                        "id": r["id"],
                        "name": name,
                        "entity_type": _normalize_entity_type(r["raw_type"]),
                    }

        return {
            "claim_id": claim_rec["claim_id"],
            "claim_text": claim_text,
            "status": claim_rec["status"] or "UNVERIFIED",
            "verification_note": claim_rec["verification_note"] or "",
            "verified_at": claim_rec["verified_at"],
            "entities": list(ent_map.values()),
            "sources": sources,
        }


def update_claim_verification(
    claim_id: str,
    status: str,
    note: str | None = None,
) -> dict[str, Any] | None:
    """Persist journalist verification status and optional note on a :Claim node."""
    cleaned_status = (status or "UNVERIFIED").strip().upper()
    if cleaned_status not in _VALID_CLAIM_STATUSES:
        raise ValueError(f"Invalid claim status '{status}'. Must be one of {sorted(_VALID_CLAIM_STATUSES)}.")

    verified_at = datetime.now(timezone.utc).isoformat() if cleaned_status != "UNVERIFIED" else None
    cleaned_note = note.strip() if note is not None else None

    with get_session() as session:
        rec = session.run(
            """
            MATCH (c:Claim {id: $claim_id})
            SET c.status            = $status,
                c.verification_note = CASE WHEN $note IS NOT NULL THEN $note ELSE c.verification_note END,
                c.verified_at       = $verified_at
            RETURN
                c.id                AS claim_id,
                c.text              AS claim_text,
                c.status            AS status,
                c.verification_note AS verification_note,
                c.verified_at       AS verified_at
            """,
            claim_id=claim_id,
            status=cleaned_status,
            note=cleaned_note,
            verified_at=verified_at,
        ).single()

        if not rec:
            return None
        return dict(rec)


# ── 5. Legacy & Focused Graph / Hybrid Search (with investigation scoping) ───

def retrieve_evidence(
    entity_name: str,
    investigation_date: date | None = None,
    min_trust_threshold: float = 0.10,
    max_results: int = 20,
    investigation_id: str | None = None,
) -> dict[str, Any]:
    """Retrieve evidence using hybrid search (vector similarity + graph traversal)."""
    anchor = investigation_date or date.today()
    doc_where, scope_params = _doc_scope_clause("d", investigation_id)

    with get_session() as session:
        doc_records = []
        try:
            query_embedding = get_embedding(entity_name)
            vector_result = session.run(
                f"""
                CALL db.index.vector.queryNodes(
                    'chunk_embeddings', $top_k, $embedding
                )
                YIELD node AS chunk, score AS similarity
                MATCH (d:Document)-[:HAS_CHUNK]->(chunk)
                WHERE ({doc_where})
                  AND (d.publication_date IS NULL OR d.publication_date <= $anchor)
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
                top_k=max_results * 2,
                anchor=anchor.isoformat(),
                limit=max_results,
                **scope_params,
            )
            doc_records = [dict(r) for r in vector_result]
        except Exception as exc:  # noqa: BLE001
            logger.warning("Vector search failed (falling back to exact match): %s", exc)

        if not doc_records:
            fallback_result = session.run(
                f"""
                MATCH (e:Entity)<-[:MENTIONS]-(d:Document)
                WHERE ({doc_where})
                  AND toLower(e.name) CONTAINS $name_lower
                  AND (d.publication_date IS NULL OR d.publication_date <= $anchor)
                RETURN DISTINCT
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
                **scope_params,
            )
            doc_records = [dict(r) for r in fallback_result]

        evidence_list = []
        for rec in doc_records:
            doc_id = rec["doc_id"]
            pub_date_str = rec.get("publication_date")
            pub_date = date.fromisoformat(pub_date_str[:10]) if pub_date_str else date.today()

            corroboration = _get_corroboration_count(session, doc_id, investigation_id=investigation_id)
            has_conflict = _check_for_conflict(session, doc_id, investigation_id=investigation_id)

            trust_score = compute_trust_score(
                source_type=rec.get("source_type", "press_release"),
                document_date=pub_date,
                corroboration_count=corroboration,
                has_conflict=has_conflict,
                investigation_date=anchor,
            )

            if trust_score < min_trust_threshold:
                continue

            relations = _get_entity_relations(session, entity_name, doc_id, anchor)
            claims = _get_document_claims(session, doc_id)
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
    investigation_id: str | None = None,
) -> dict[str, Any]:
    """Return a clean, focused, bidirectional ego-graph with real predicate verbs and entity subtypes."""
    anchor = investigation_date or date.today()
    depth = min(max(depth, 1), 2)
    doc_where, scope_params = _doc_scope_clause("d", investigation_id)

    with get_session() as session:
        # Resolve allowed doc_ids for scoping
        scope_docs_res = session.run(
            f"MATCH (d:Document) WHERE {doc_where} RETURN d.id AS id, d.title AS title",
            **scope_params,
        )
        scope_doc_titles = {r["id"]: (r["title"] or "Untitled Document") for r in scope_docs_res}
        scope_doc_ids = list(scope_doc_titles.keys())
        if not scope_doc_ids:
            return {
                "entity": entity_name,
                "investigation_date": anchor.isoformat(),
                "nodes": [],
                "edges": [],
            }

        # Find center entity (exact match first, then CONTAINS)
        center_rows = list(session.run(
            """
            MATCH (d:Document)-[:MENTIONS]->(e:Entity)
            WHERE d.id IN $doc_ids AND toLower(e.name) = $name_lower
            RETURN e.id AS id, e.name AS name, e.type AS raw_type, count(DISTINCT d) AS cnt
            ORDER BY cnt DESC LIMIT 1
            """,
            doc_ids=scope_doc_ids,
            name_lower=entity_name.strip().lower(),
        ))
        if not center_rows:
            center_rows = list(session.run(
                """
                MATCH (d:Document)-[:MENTIONS]->(e:Entity)
                WHERE d.id IN $doc_ids AND toLower(e.name) CONTAINS $name_lower
                RETURN e.id AS id, e.name AS name, e.type AS raw_type, count(DISTINCT d) AS cnt
                ORDER BY cnt DESC LIMIT 1
                """,
                doc_ids=scope_doc_ids,
                name_lower=entity_name.strip().lower(),
            ))

        if not center_rows:
            return {
                "entity": entity_name,
                "investigation_date": anchor.isoformat(),
                "nodes": [],
                "edges": [],
            }

        center = center_rows[0]
        center_id = center["id"]

        node_map: dict[str, dict[str, Any]] = {
            center_id: {
                "id": center_id,
                "name": center["name"],
                "type": "Entity",
                "entity_type": _normalize_entity_type(center["raw_type"]),
                "hop": 0,
            }
        }
        edges: list[dict[str, Any]] = []
        edge_seen: set[tuple[str, str, str]] = set()

        # Hop 1 — bidirectional edges directly touching center
        hop1_rows = list(session.run(
            """
            MATCH (a:Entity)-[r:RELATED_TO]->(b:Entity)
            WHERE (a.id = $cid OR b.id = $cid)
              AND (r.source_doc_id IS NULL OR r.source_doc_id IN $doc_ids)
              AND (r.valid_from IS NULL OR r.valid_from <= $anchor)
              AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
            RETURN
                a.id AS aid, a.name AS aname, a.type AS atype,
                b.id AS bid, b.name AS bname, b.type AS btype,
                r.relation_type AS predicate,
                r.valid_from AS valid_from, r.valid_to AS valid_to,
                r.source_doc_id AS source_doc_id, r.weight AS weight
            LIMIT 24
            """,
            cid=center_id,
            doc_ids=scope_doc_ids,
            anchor=anchor.isoformat(),
        ))

        hop1_neighbors: list[str] = []
        for r in hop1_rows:
            if is_junk_entity(r["aname"]) or is_junk_entity(r["bname"]):
                continue
            for nid, nname, ntype in (
                (r["aid"], r["aname"], r["atype"]),
                (r["bid"], r["bname"], r["btype"]),
            ):
                if nid not in node_map:
                    node_map[nid] = {
                        "id": nid,
                        "name": nname,
                        "type": "Entity",
                        "entity_type": _normalize_entity_type(ntype),
                        "hop": 1,
                    }
                    hop1_neighbors.append(nid)
            pred = (r["predicate"] or "RELATED_TO").strip().upper()
            ekey = (r["aid"], r["bid"], pred)
            if ekey not in edge_seen:
                edge_seen.add(ekey)
                sdid = r["source_doc_id"]
                edges.append({
                    "source": r["aid"],
                    "target": r["bid"],
                    "relation_type": pred,
                    "valid_from": r["valid_from"],
                    "valid_to": r["valid_to"],
                    "source_doc_id": sdid,
                    "source_doc_title": scope_doc_titles.get(sdid),
                    "weight": float(r["weight"] or 1.0),
                })

        # Hop 2 — capped secondary connections so the visual ego-graph stays crisp
        if depth >= 2 and hop1_neighbors and len(node_map) < 28:
            hop2_rows = session.run(
                """
                MATCH (a:Entity)-[r:RELATED_TO]->(b:Entity)
                WHERE (a.id IN $nbrs OR b.id IN $nbrs)
                  AND a.id <> $cid AND b.id <> $cid
                  AND (r.source_doc_id IS NULL OR r.source_doc_id IN $doc_ids)
                  AND (r.valid_from IS NULL OR r.valid_from <= $anchor)
                  AND (r.valid_to   IS NULL OR r.valid_to   >= $anchor)
                RETURN
                    a.id AS aid, a.name AS aname, a.type AS atype,
                    b.id AS bid, b.name AS bname, b.type AS btype,
                    r.relation_type AS predicate,
                    r.valid_from AS valid_from, r.valid_to AS valid_to,
                    r.source_doc_id AS source_doc_id, r.weight AS weight
                LIMIT 18
                """,
                nbrs=hop1_neighbors[:14],
                cid=center_id,
                doc_ids=scope_doc_ids,
                anchor=anchor.isoformat(),
            )
            for r in hop2_rows:
                if len(node_map) >= 32:
                    break
                if is_junk_entity(r["aname"]) or is_junk_entity(r["bname"]):
                    continue
                for nid, nname, ntype in (
                    (r["aid"], r["aname"], r["atype"]),
                    (r["bid"], r["bname"], r["btype"]),
                ):
                    if nid not in node_map:
                        node_map[nid] = {
                            "id": nid,
                            "name": nname,
                            "type": "Entity",
                            "entity_type": _normalize_entity_type(ntype),
                            "hop": 2,
                        }
                pred = (r["predicate"] or "RELATED_TO").strip().upper()
                ekey = (r["aid"], r["bid"], pred)
                if ekey not in edge_seen:
                    edge_seen.add(ekey)
                    sdid = r["source_doc_id"]
                    edges.append({
                        "source": r["aid"],
                        "target": r["bid"],
                        "relation_type": pred,
                        "valid_from": r["valid_from"],
                        "valid_to": r["valid_to"],
                        "source_doc_id": sdid,
                        "source_doc_title": scope_doc_titles.get(sdid),
                        "weight": float(r["weight"] or 1.0),
                    })

    return {
        "entity": center["name"],
        "investigation_date": anchor.isoformat(),
        "nodes": list(node_map.values()),
        "edges": edges,
    }


def retrieve_nodes_by_type(
    node_type: str,
    limit: int = 50,
    investigation_id: str | None = None,
) -> dict[str, Any]:
    """Return nodes of a specific type and their immediate connections (preserving entity_type & verbs)."""
    valid_types = {"Entity", "Document", "Claim", "Chunk"}
    if node_type not in valid_types:
        raise ValueError(f"Invalid node type: {node_type}")

    doc_where, scope_params = _doc_scope_clause("d", investigation_id)
    is_scoped = doc_where.upper() != "TRUE"

    with get_session() as session:
        if is_scoped:
            if node_type == "Document":
                match_clause = f"MATCH (n:Document) WHERE {doc_where.replace('d.', 'n.')}"
            elif node_type == "Entity":
                match_clause = f"MATCH (d:Document)-[:MENTIONS]->(n:Entity) WHERE {doc_where} WITH DISTINCT n, scope_doc_ids"
            elif node_type == "Claim":
                match_clause = f"MATCH (d:Document)-[:SUPPORTS|CONTRADICTS]->(n:Claim) WHERE {doc_where} WITH DISTINCT n, scope_doc_ids"
            else:
                match_clause = f"MATCH (d:Document)-[:HAS_CHUNK]->(n:Chunk) WHERE {doc_where} WITH DISTINCT n, scope_doc_ids"
            cypher = f"""
                MATCH (sd:Document) WHERE {doc_where.replace('d.', 'sd.')}
                WITH collect(DISTINCT sd.id) AS scope_doc_ids
                {match_clause}
                WITH n, scope_doc_ids LIMIT $limit
                OPTIONAL MATCH (n)-[r]-(m)
                  WHERE NOT m:Document OR m.id IN scope_doc_ids
                RETURN n, r, m
            """
            result = session.run(cypher, limit=limit, **scope_params)
        else:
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
                label = list(n.labels)[0] if n.labels else node_type
                name = n.get("name") or n.get("title") or n.get("text") or "Unknown"
                if label == "Entity" and is_junk_entity(name):
                    continue
                node_map[n.element_id] = {
                    "id": n.get("id") or n.element_id,
                    "name": name,
                    "type": label,
                    "entity_type": _normalize_entity_type(n.get("type")) if label == "Entity" else None,
                    "trust_score": n.get("trust_score"),
                    "source_type": n.get("source_type"),
                    "status": n.get("status"),
                    "file_hash": n.get("original_file_hash") or n.get("file_hash"),
                }

            r = record.get("r")
            m = record.get("m")
            if r and m:
                mlabel = list(m.labels)[0] if m.labels else "Unknown"
                mname = m.get("name") or m.get("title") or m.get("text") or "Unknown"
                if mlabel == "Entity" and is_junk_entity(mname):
                    continue
                if m.element_id not in node_map:
                    node_map[m.element_id] = {
                        "id": m.get("id") or m.element_id,
                        "name": mname,
                        "type": mlabel,
                        "entity_type": _normalize_entity_type(m.get("type")) if mlabel == "Entity" else None,
                        "trust_score": m.get("trust_score"),
                        "source_type": m.get("source_type"),
                        "status": m.get("status"),
                        "file_hash": m.get("original_file_hash") or m.get("file_hash"),
                    }
                edges.append({
                    "source": r.start_node.get("id") or r.start_node.element_id,
                    "target": r.end_node.get("id") or r.end_node.element_id,
                    "relation_type": r.get("relation_type") or r.type,
                })

    return {
        "nodes": list(node_map.values()),
        "edges": edges,
    }


# ── Private helpers ───────────────────────────────────────────────────────────

def _get_corroboration_count(
    session,
    doc_id: str,
    investigation_id: str | None = None,
) -> int:
    other_where, scope_params = _doc_scope_clause("other", investigation_id)
    result = session.run(
        f"""
        MATCH (d:Document {{id: $doc_id}})-[:MENTIONS]->(e:Entity)<-[:MENTIONS]-(other:Document)
        WHERE other.id <> $doc_id AND {other_where}
        RETURN count(DISTINCT other) AS cnt
        """,
        doc_id=doc_id,
        **scope_params,
    )
    record = result.single()
    return record["cnt"] if record else 0


def _check_for_conflict(
    session,
    doc_id: str,
    investigation_id: str | None = None,
) -> bool:
    other_where, scope_params = _doc_scope_clause("other", investigation_id)
    result = session.run(
        f"""
        MATCH (d:Document {{id: $doc_id}})-[:CONTRADICTS]->(c:Claim)
              <-[:SUPPORTS]-(other:Document)
        WHERE other.trust_score > 0.75 AND {other_where}
        RETURN count(other) AS cnt
        """,
        doc_id=doc_id,
        **scope_params,
    )
    record = result.single()
    return (record["cnt"] if record else 0) > 0


def _get_entity_relations(
    session,
    entity_name: str,
    doc_id: str,
    anchor: date,
) -> list[dict]:
    result = session.run(
        """
        MATCH (a:Entity)-[r:RELATED_TO {source_doc_id: $doc_id}]->(b:Entity)
        WHERE (toLower(a.name) CONTAINS $name_lower OR toLower(b.name) CONTAINS $name_lower)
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
    return [dict(r) for r in result if not is_junk_entity(r["subject"]) and not is_junk_entity(r["object"])]


def _get_document_claims(session, doc_id: str) -> list[dict]:
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[r:SUPPORTS|CONTRADICTS]->(c:Claim)
        RETURN
            c.id     AS claim_id,
            c.text   AS claim_text,
            coalesce(c.status, 'UNVERIFIED') AS status,
            type(r)  AS relationship
        """,
        doc_id=doc_id,
    )
    return [dict(r) for r in result]


def _get_document_chunks(session, doc_id: str, limit: int = 5) -> list[dict]:
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[:HAS_CHUNK]->(c:Chunk)
        RETURN
            c.id   AS chunk_id,
            c.text AS text
        ORDER BY coalesce(c.chunk_index, 0) ASC, c.id ASC
        LIMIT $limit
        """,
        doc_id=doc_id,
        limit=limit,
    )
    return [dict(r) for r in result]


def _get_document_chunks_all(session, doc_id: str) -> list[dict]:
    result = session.run(
        """
        MATCH (d:Document {id: $doc_id})-[:HAS_CHUNK]->(c:Chunk)
        RETURN
            c.id          AS chunk_id,
            c.chunk_index AS chunk_index,
            c.text        AS text
        ORDER BY coalesce(c.chunk_index, 0) ASC, c.id ASC
        """,
        doc_id=doc_id,
    )
    return [dict(r) for r in result]
