"""
Evidence Orchestration Module
==============================

Sits downstream of the Ingestion & Normalisation pipeline.

Pipeline:
  1. Ingestion task completes → triggers ``graph_ingest`` Celery task
  2. ``graph_ingest`` populates Neo4j (entities, claims, bi-temporal edges)
  3. FastAPI router exposes ``/orchestration/query`` and ``/orchestration/graph``
  4. Trust scorer computes T(e) per evidence node; aggregator produces verdict
"""
