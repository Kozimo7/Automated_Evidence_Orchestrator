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
