# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Investigative journalists and OSINT analysts conducting local, sovereign multi-format evidence investigations, as well as academic evaluators observing live pipeline demonstrations during a dissertation defense.

## Product Purpose

Evidence Orchestrator ingests heterogeneous unstructured evidence (PDFs, office documents, spreadsheets, emails, images, audio, and video), normalizes it locally into a Unified Evidence Schema with cryptographic SHA-256 provenance, extracts entities, claims, and semantic chunks via local LLMs into a bi-temporal Neo4j knowledge graph, and computes probabilistic claim-level trust scores across corroborating sources. Success means an investigator can upload raw files, track pipeline progress, inspect originals alongside extracted transcripts/chunks/entities/claims, and interrogate entity-document-claim graphs with clear provenance and zero ambiguity.

## Positioning

Local-first, data-sovereign investigative evidence workbench that keeps all databases, queues, and storage local while supporting optional dynamic Google Colab GPU offload (with automatic local CPU/Ollama fallback), combining multi-format ingestion (OCR, Whisper transcription, smart chunking), bi-temporal GraphRAG (Neo4j + Ollama LLMs), and probabilistic multi-source trust scoring (`1 - ∏(1 - T(eᵢ))`) with cascading delete sanitization across storage, PostgreSQL, and Neo4j.

## Operating Context

Used primarily in daytime newsrooms and presented on bright university lecture-hall projectors (requiring high-contrast light-first legibility as the primary workspace, with an optional dark theme toggle for dim analysis desks). Investigators move continuously across five core workflows:
1. **Overview** (`/`) — rapid intake via drag-and-drop upload, pipeline throughput summary, recent evidence triage with inline progress/retry, and Neo4j/format telemetry.
2. **Evidence Vault** (`/files`) — dense, scannable table (with optional card-grid toggle) for searching, filtering by status/type, sorting ingested files, monitoring live 4-stage per-file pipeline progress (`Parse → LLM → Embed → Neo4j`), copying SHA-256 digests, and retrying failed ingestions.
3. **Evidence Detail** (`/files/:id`) — split-pane inspection pairing original media/document preview with live pipeline progress or failure retry banner, tabbed analysis (Transcript, expandable Semantic Chunks, Extracted Entities/Claims when present, and copyable SHA-256 Metadata), plus manual Graph re-ingestion and cascading delete.
4. **Orchestrator** (`/orchestrator`) — interactive GraphRAG investigation workspace with entity/document search, suggested entities, node-type queries (`Entity`, `Document`, `Claim`, `Chunk`), bi-temporal investigation date filter, hop depth (`1–3`), minimum trust threshold filter, interactive zoomable/pannable force graph, and a side inspector switching cleanly between overall Investigation Summary (claim confidence + ranked evidence chain) and clicked-node details.
5. **Processing Queue** (`/processing`) & **System Admin** (`/admin`) — live Celery task progress, worker logs, backing-service health and uptimes (FastAPI, PostgreSQL, Redis, Neo4j, Celery, Ollama, Colab GPU, Storage), dynamic Local CPU ↔ Colab GPU compute routing & connection test, live API endpoint latency probes, active Ollama models, environment settings, and a guarded Danger Zone for full System Wipe.

## Capabilities and Constraints

- **Product Name:** Evidence Orchestrator.
- **Scope:** Frontend-only redesign inside `frontend/`; zero backend API or schema changes on this branch. Consumes all FastAPI endpoints across `/api/v1/ingest` (including `/{id}/retry` and live `progress`/`stage`/`error` fields), `/api/v1/admin/compute-settings` (GET/PUT/test), `/orchestration`, `/health`, `/health/services`, `/system/settings`, and `/system/info`, keeping existing routes (`/`, `/files`, `/files/:id`, `/processing`, `/orchestrator`, `/admin`) intact.
- **Technical Stack:** Existing React + Vite + `react-router-dom` frontend with vanilla CSS custom properties and crisp custom inline SVG icons (no new heavy CSS/icon dependencies, zero emojis as UI icons).
- **Interaction Standards:** No native browser `alert()` or `window.confirm()` dialogs; use accessible in-app confirmation dialogs and non-blocking toast notifications. Destructive full-system wipe lives in a guarded Danger Zone on System Admin rather than the Vault toolbar.
- **Live Status Accuracy:** Sidebar system health reflects real API/service health rather than a hardcoded online badge, and Admin uptime reads from the actual `/system/info` `uptimes` payload.

## Brand Commitments

- Keep the product name **Evidence Orchestrator**.
- Serious, authoritative investigative journalism and archival-grade tooling — never novelty cyber/neon aesthetics or generic SaaS decoration.

## Evidence on Hand

- Live local FastAPI backend endpoints for ingestion stats, evidence listing/download/JSON, worker task/log streaming, Neo4j GraphRAG queries (`queryEvidence`, `queryGraph`, `queryNodesByType`), service health, uptimes, Ollama models, and system settings.
- When backend services are offline during UI review, states must handle empty/unavailable API responses gracefully without crashing or inventing false live metrics.

## Product Principles

1. **Provenance is first-class:** Every claim, chunk, and entity traces cleanly back to its source document, SHA-256 hash, and corroboration score.
2. **Legible under bright light and projection:** Clear visual hierarchy, restrained semantics, and scannable data density take priority over decorative effects.
3. **One unified operational vocabulary:** Every view shares consistent stat summaries, status indicators, tables, controls, modals, and feedback patterns.
4. **Safe by structure:** High-impact destructive operations (cascading delete, full system wipe) are isolated, clearly explained, and intentionally confirmed in-app.
5. **The tool disappears into the investigation:** Familiar, dependable workbench affordances let journalists focus on connections and evidence rather than fighting the interface.

## Accessibility & Inclusion

- Target WCAG AA color contrast across both light (default) and dark themes, tuned for daytime monitor and bright projector legibility.
- Full keyboard focus visibility, accessible modal/dialog patterns, and responsive layouts down to smaller laptop/tablet viewports without horizontal overflow.
