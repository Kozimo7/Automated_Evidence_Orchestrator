"""
Neo4j connection management for the Evidence Orchestrator.

Provides a thin wrapper around the neo4j Python driver, exposing:
  - A singleton driver instance (connect-on-first-use)
  - A context manager for sessions
  - Constraint / index bootstrap on startup
"""

import logging
from contextlib import contextmanager
from typing import Generator

from neo4j import GraphDatabase, Session

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

_driver = None


def get_driver():
    """Return (and lazily initialise) the shared Neo4j driver."""
    global _driver
    if _driver is None:
        logger.info("Connecting to Neo4j at %s", settings.NEO4J_URI)
        _driver = GraphDatabase.driver(
            settings.NEO4J_URI,
            auth=(settings.NEO4J_USER, settings.NEO4J_PASSWORD),
        )
        _driver.verify_connectivity()
        logger.info("Neo4j connection verified.")
    return _driver


def close_driver():
    """Cleanly close the driver on application shutdown."""
    global _driver
    if _driver:
        _driver.close()
        _driver = None
        logger.info("Neo4j driver closed.")


@contextmanager
def get_session() -> Generator[Session, None, None]:
    """Yield a Neo4j session, ensuring it is closed after use."""
    driver = get_driver()
    session = driver.session(database=settings.NEO4J_DATABASE)
    try:
        yield session
    finally:
        session.close()


# ── Schema Constraints & Indexes ──────────────────────────────────────────────
# Called once at startup via the FastAPI lifespan hook.

BOOTSTRAP_QUERIES = [
    # Uniqueness constraints
    "CREATE CONSTRAINT doc_id IF NOT EXISTS FOR (d:Document) REQUIRE d.id IS UNIQUE",
    "CREATE CONSTRAINT entity_id IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE",
    "CREATE CONSTRAINT claim_id IF NOT EXISTS FOR (c:Claim) REQUIRE c.id IS UNIQUE",
    "CREATE CONSTRAINT chunk_id IF NOT EXISTS FOR (ch:Chunk) REQUIRE ch.id IS UNIQUE",
    # Indexes for common lookups
    "CREATE INDEX doc_hash IF NOT EXISTS FOR (d:Document) ON (d.original_file_hash)",
    "CREATE INDEX doc_investigation_id IF NOT EXISTS FOR (d:Document) ON (d.investigation_id)",
    "CREATE INDEX entity_name IF NOT EXISTS FOR (e:Entity) ON (e.name)",
    "CREATE INDEX doc_source_type IF NOT EXISTS FOR (d:Document) ON (d.source_type)",
    "CREATE INDEX doc_pub_date IF NOT EXISTS FOR (d:Document) ON (d.publication_date)",
]

# Vector index is created separately because it requires a runtime dimension value.
_VECTOR_INDEX_QUERY = """
CREATE VECTOR INDEX chunk_embeddings IF NOT EXISTS
FOR (ch:Chunk) ON (ch.embedding)
OPTIONS {{
    indexConfig: {{
        `vector.dimensions`: {dim},
        `vector.similarity_function`: 'cosine'
    }}
}}
"""


def bootstrap_schema():
    """Create constraints, indexes, and vector index if they don't exist yet."""
    with get_session() as session:
        for query in BOOTSTRAP_QUERIES:
            try:
                session.run(query)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Schema bootstrap query skipped: %s — %s", query[:60], exc)

        # Vector index (dimension from settings)
        try:
            session.run(
                _VECTOR_INDEX_QUERY.format(dim=settings.VECTOR_INDEX_DIMENSION)
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("Vector index bootstrap skipped: %s", exc)

    logger.info("Neo4j schema bootstrap complete.")


def delete_document_from_graph(doc_id: str):
    """Delete a document, its exclusive chunks, and cleanup orphaned claims/entities."""
    with get_session() as session:
        # 1. Delete the Document and its Chunks
        session.run(
            """
            MATCH (d:Document {id: $doc_id})
            OPTIONAL MATCH (d)-[:HAS_CHUNK]->(ch:Chunk)
            DETACH DELETE d, ch
            """,
            doc_id=doc_id,
        )
        
        # 2. Delete any edges RELATED_TO where source_doc_id = $doc_id
        session.run(
            """
            MATCH ()-[r:RELATED_TO {source_doc_id: $doc_id}]->()
            DELETE r
            """,
            doc_id=doc_id,
        )
        
        # 3. Cleanup orphaned Entities and Claims (nodes with NO relationships)
        session.run(
            """
            MATCH (n)
            WHERE (n:Entity OR n:Claim) AND NOT (n)-[]-()
            DELETE n
            """
        )
        logger.info("Deleted document %s from Neo4j graph and cleaned up orphans.", doc_id)


def set_document_investigation(doc_id: str, investigation_id: str | None) -> None:
    """Tag (or clear) the investigation_id property on a Neo4j :Document node."""
    with get_session() as session:
        session.run(
            """
            MATCH (d:Document {id: $doc_id})
            SET d.investigation_id = $investigation_id
            """,
            doc_id=doc_id,
            investigation_id=investigation_id,
        )


def sync_document_investigations(doc_inv_pairs: list[tuple[str, str | None]]) -> int:
    """Batch-sync PostgreSQL investigation_id assignments onto Neo4j :Document nodes."""
    if not doc_inv_pairs:
        return 0
    rows = [{"doc_id": doc_id, "investigation_id": inv_id} for doc_id, inv_id in doc_inv_pairs]
    with get_session() as session:
        res = session.run(
            """
            UNWIND $rows AS row
            MATCH (d:Document {id: row.doc_id})
            SET d.investigation_id = row.investigation_id
            RETURN count(d) AS updated
            """,
            rows=rows,
        )
        rec = res.single()
        return rec["updated"] if rec else 0


def get_document_graph_counts(doc_ids: list[str]) -> dict[str, dict[str, int]]:
    """Return {doc_id: {'entities': int, 'claims': int}} from Neo4j in one query."""
    if not doc_ids:
        return {}
    from app.orchestration.extractor import JUNK_ENTITY_NAMES

    with get_session() as session:
        res = session.run(
            """
            UNWIND $doc_ids AS did
            OPTIONAL MATCH (d:Document {id: did})
            OPTIONAL MATCH (d)-[:MENTIONS]->(e:Entity)
              WHERE e.name IS NOT NULL
                AND size(trim(e.name)) >= 2
                AND NOT toLower(trim(e.name)) IN $junk_names
            WITH did, d, count(DISTINCT e) AS entity_count
            OPTIONAL MATCH (d)-[:SUPPORTS|CONTRADICTS]->(c:Claim)
            RETURN did AS doc_id, entity_count, count(DISTINCT c) AS claim_count
            """,
            doc_ids=doc_ids,
            junk_names=list(JUNK_ENTITY_NAMES),
        )
        return {
            r["doc_id"]: {
                "entities": int(r["entity_count"] or 0),
                "claims": int(r["claim_count"] or 0),
            }
            for r in res
        }
