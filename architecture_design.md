Automated Evidence Orchestrator: Ingestion & Normalisation

This document outlines the architecture, technology stack, and processing pipeline for the Ingestion & Normalisation Module (Proof of Concept phase).

1. Project Context

As part of the Automated Evidence Orchestration & Fact-Checking Workflow, this module acts as the "funnel" for all raw evidence. It accepts unstructured files (PDFs, images, audio), processes them locally to ensure data sovereignty, and normalizes the output into a unified JSON schema ready for Knowledge Graph Extraction (GraphRAG).

2. POC Architecture (AWS Targeted, Locally Executed)

Because this is currently a Proof of Concept and demo prototype, the architecture is designed to be lightweight, easy to deploy locally (via Docker), and entirely open-source to guarantee data privacy from Day 1.

Note on Infrastructure: While the ultimate production system is designed to scale on AWS (utilizing enterprise services like S3, ECS Fargate, SQS, and Step Functions), the current POC environment operates entirely locally. This local-first approach drastically simplifies development for the prototype while fulfilling the strict data sovereignty requirements of investigative journalism.

Core Stack

Backend Framework: FastAPI (Python) - Fast, modern, and supports async operations natively.

Task Queue: Celery + Redis - For handling asynchronous, long-running tasks like video transcription without blocking the main API.

Database (Metadata): PostgreSQL - To store file metadata, relationships, and the immutable audit trail (hashes).

Storage (Files): Local File System (or a local MinIO instance to simulate Amazon S3).

3. Pre-Created AI & Processing Models

To guarantee immediate data sovereignty and avoid building complex ML pipelines from scratch, the system integrates industry-standard open-source tools:

Document Parsing & OCR: Unstructured.io + Tesseract

Why: Automatically detects file types (PDF, DOCX, JPG) and extracts text while preserving bounding boxes and metadata. Runs entirely locally.

Audio/Video Transcription: Whisper (Open Source)

Why: State-of-the-art speech recognition. It processes MP3/MP4 files locally and generates highly accurate text with timestamps.

4. Processing Pipeline

Upload Initiation: User uploads a file via the frontend.

Validation & Hashing: * The FastAPI backend receives the file.

Generates a SHA-256 hash to guarantee evidence integrity.

Saves the raw file to local storage.

Task Queuing: FastAPI creates a database record (Status: PENDING) and sends a message to the Celery/Redis queue.

Asynchronous Processing:

Text/PDF/Image: Celery worker routes the file to Unstructured.io / Tesseract for OCR and text extraction.

Audio/Video: Celery worker routes the file to the local Whisper model for transcription.

Normalisation: The extracted text and metadata are mapped to the Unified Evidence Schema (see below).

Finalization: The JSON is saved, and the PostgreSQL database is updated (Status: COMPLETED).

5. Unified Evidence Schema (JSON)

All processed files, regardless of their original format, will output to this standardized schema:

{
  "evidence_id": "uuid-v4",
  "file_name": "name.file_type"
  "file_type": "pdf", // Examples: "pdf", "audio", "photo", "video", "email", "spreadsheet"
  "source_mime_type": "application/pdf",
  "original_file_hash": "sha256-hash-here",
  "upload_timestamp": "2026-05-29T10:00:00Z",
  "metadata": {
    "author": "John Doe",
    "creation_date": "2023-01-15",
    "language": "en"
  },
  "content": "Full extracted text goes here...",
  "pages": [
    {
      "page_number": 1,
      "text": "Text on page 1..."
    }
  ],
  "processing_history": [
    {
      "action": "UPLOADED",
      "timestamp": "2026-05-29T10:00:00Z"
    },
    {
      "action": "OCR_COMPLETED",
      "tool": "tesseract-v5",
      "timestamp": "2026-05-29T10:01:23Z"
    }
  ]
}


6. Security & Auditability Principles

Immutable Hashing: Every file is hashed upon upload. Any downstream claim made by the GraphRAG system will reference this specific hash.

Air-gapped Capability: Because the POC relies on Whisper and Tesseract, the entire system can run without an internet connection, satisfying the highest tier of investigative journalism security requirements.

---

## Module 2: Evidence Orchestration

This module sits downstream of the Ingestion & Normalisation pipeline. It receives the normalised JSON schema output, populates the Knowledge Graph (Neo4j), and exposes a retrieval + trust-scoring engine for journalistic queries.

### 1. Module Goal

Given a journalist's query or a specific claim, the Evidence Orchestration module must:

1. **Retrieve** all linked evidence from the Knowledge Graph via multi-hop traversal
2. **Score** each piece of evidence with a probabilistic trust score based on source reliability, recency relative to the investigation period, and corroboration density
3. **Aggregate** scored evidence into a structured verdict linked directly to primary source documents

---

### 2. Technology Selection: Neo4j GraphRAG

After evaluating the current landscape of GraphRAG architectures (Microsoft GraphRAG, KAG, LightRAG, HippoRAG), **Neo4j GraphRAG** with a custom trust-scoring layer is the recommended approach for the following reasons:

| Criterion | Neo4j + Custom Trust | Microsoft GraphRAG | KAG |
|---|---|---|---|
| Data sovereignty | ✅ Fully local | ❌ Cloud LLM calls | ✅ Local |
| Custom trust scoring | ✅ First-class via Cypher | ❌ Not supported | ⚠️ Complex |
| Deterministic audit trail | ✅ Graph paths are deterministic | ⚠️ LLM-generated summaries | ✅ |
| Setup complexity | ✅ Moderate | ❌ High | ❌ Very high |
| Multi-hop retrieval | ✅ Via Cypher traversal | ✅ Strong | ✅ Strong |

The Neo4j GraphRAG Python package provides three retriever types. The `VectorCypherRetriever` is used as the primary retriever: it finds a seed document chunk via vector embedding similarity, then expands outward through the Knowledge Graph using a custom Cypher template to recover cross-document evidence chains.

---

### 3. Knowledge Graph Schema

All nodes and edges are populated from the normalised JSON output produced by Module 1.

#### Node Types

```cypher
(:Document {
  id: string,              // maps to evidence_id from JSON schema
  title: string,
  source_type: string,     // "official_record" | "leaked_doc" | "press_report" |
                           // "press_release" | "social_media" | "audio_transcript"
  author_credibility: float, // 0.0–1.0, pre-seeded for known outlets; 0.5 default
  publication_date: date,
  ingestion_date: date,
  original_file_hash: string  // SHA-256 from upload, immutable
})

(:Entity {
  id: string,
  name: string,
  type: string             // "Person" | "Organization" | "Location" | "Asset"
})

(:Claim {
  id: string,
  text: string,
  status: string           // "UNVERIFIED" | "SUPPORTED" | "CONTRADICTED"
})
```

#### Relationship Types — Bi-Temporal Edges

Every relationship carries `valid_from` / `valid_to` date properties representing **when the described state was true in the real world**, independently of ingestion date. This enables point-in-time queries essential for historical investigations.

```cypher
(:Document)-[:MENTIONS { confidence: float }]->(:Entity)

(:Entity)-[:RELATED_TO {
  relation_type: string,   // e.g. "OWNS", "EMPLOYS", "TRANSFERRED_TO"
  valid_from: date,        // extracted from document content
  valid_to: date,          // null = open-ended / still valid
  weight: float,
  source_doc_id: string
}]->(:Entity)

(:Document)-[:SUPPORTS {
  trust_score: float,
  valid_from: date,
  valid_to: date
}]->(:Claim)

(:Document)-[:CONTRADICTS {
  trust_score: float,
  valid_from: date,
  valid_to: date
}]->(:Claim)
```

> Note on conflicts: When two documents describe the same relationship with different outcomes (e.g. Document A: "X owns Y" in 2019; Document B: "X sold Y" in 2023), both edges are retained as valid temporally-scoped facts. The system surfaces both to the journalist — truth resolution is left to human judgment.

#### Future Schema Addition — Credibility Overrides

```cypher
(:CredibilityOverride {
  value: float,
  reason: string,
  overridden_by: string,
  timestamp: datetime
})
(:Document)-[:HAS_OVERRIDE]->(:CredibilityOverride)
```

In the current phase, trust scores are computed at query time from static node properties. Retroactive credibility updates are deferred to a future release where this override mechanism will allow explicit, auditable corrections without mutating stored scores.

---

### 4. Retrieval Pipeline

```
Journalist Query
      │
      ▼
Claim Decomposition (LLM)
"X owns Y" → [X, OWNS, Y] triple
      │
      ▼
Neo4j VectorCypherRetriever
  1. Embed query → find seed document chunks (vector similarity)
  2. Expand via Cypher multi-hop traversal
  3. Return evidence nodes + relationship paths
      │
      ▼
Trust Score Calculator
  Per evidence node: compute T(e) ∈ [0,1]
      │
      ▼
Evidence Aggregator (LLM)
  Produce structured verdict + audit trail
```

#### Core Cypher Query — Point-in-Time Evidence Retrieval

```cypher
MATCH path = (e:Entity {name: $entityName})
             <-[:MENTIONS]-(d:Document)
             -[:SUPPORTS|CONTRADICTS]->(c:Claim)
WHERE d.trust_score > $minThreshold
  AND ($investigationDate IS NULL
       OR (d.publication_date <= $investigationDate))
RETURN c.text           AS claim,
       collect(d.title) AS sources,
       collect(d.trust_score) AS scores,
       relationships(path) AS evidence_chain
ORDER BY size(collect(d.title)) DESC
```

For relationship queries scoped to a historical window:

```cypher
MATCH (a:Entity {name: $entityName})-[r:RELATED_TO]->(b:Entity)
WHERE r.valid_from <= $investigationDate
  AND (r.valid_to IS NULL OR r.valid_to >= $investigationDate)
RETURN a.name, r.relation_type, b.name, r.valid_from, r.valid_to
```

---

### 5. Probabilistic Trust Score

#### Per-Evidence Score T(e)

Each retrieved evidence node is scored using a weighted geometric mean of four independent sub-scores:

```
T(e) = S(e)^0.30 · R(e)^0.15 · C(e)^0.35 · K(e)^0.20
```

The geometric mean ensures a single zero sub-score collapses the overall score, preventing a well-corroborated but internally inconsistent document from being over-trusted.

| Sub-score | Symbol | Description | Weight |
|---|---|---|---|
| Source Type | S(e) | Lookup by `source_type` | 0.30 |
| Recency | R(e) | Exponential decay relative to investigation date | 0.15 |
| Corroboration | C(e) | Number of other documents referencing the same claim | 0.35 |
| Consistency | K(e) | Penalises contradiction of high-trust sources | 0.20 |

**Source Type Lookup — S(e)**

| Source Type | Score |
|---|---|
| Official record (court filing, public register) | 0.95 |
| Leaked authenticated document | 0.80 |
| Corroborated press report | 0.70 |
| Unverified press release | 0.45 |
| Audio/video transcript (unverified) | 0.35 |
| Social media / anonymous | 0.20 |

**Recency — R(e)** (relative to `investigation_date`, defaults to today)

```
R(e) = exp(-0.001 · |investigation_date - document_date|_in_days)
```

A 2019 document is not penalised when the investigation window is 2019. A 2019 document is appropriately down-weighted when verifying a claim about a 2024 event.

**Corroboration — C(e)**

```
C(e) = 1 - exp(-0.3 · corroboration_count)
```

- 0 corroborating documents → C = 0.00
- 3 corroborating documents → C ≈ 0.59
- 10 corroborating documents → C ≈ 0.95

**Consistency — K(e)**

```
K(e) = 1.0   if document does not contradict any high-trust source
K(e) = 0.2   if document contradicts a source with T(e) > 0.75
```

#### Claim-Level Confidence

After scoring all `n` retrieved evidence nodes for a claim, the claim-level confidence is:

```
Confidence(claim) = 1 - ∏(1 - T(eᵢ))   for i = 1..n
```

This grows as more independent evidence accumulates but asymptotically approaches — never reaches — 1.0, preserving epistemic humility appropriate for investigative contexts.

**Example:** Two evidence pieces with T = 0.75 and T = 0.60:
```
Confidence = 1 - (0.25 × 0.40) = 1 - 0.10 = 0.90
```

---

### 6. Implementation Stack

| Component | Technology |
|---|---|
| Graph Database | Neo4j (local Docker) |
| GraphRAG Framework | neo4j-graphrag Python package |
| Embeddings | Ollama + nomic-embed-text (local) |
| LLM (claim decomposition & aggregation) | Ollama + Mistral / Llama 3.1 (local) |
| Trust score computation | Custom Python service reading Neo4j properties |
| Orchestration API | FastAPI (shared with Module 1) |
| Language scope | English only (v1) |

---

### 7. Scope & Constraints (v1)

- **Language:** English-language documents only. Multilingual support (Romanian, etc.) is a post-prototype extension.
- **Credibility feedback:** Journalist corrections do not retroactively update stored scores in this phase. Overrides are planned for a future release.
- **Conflict resolution:** The system never adjudicates between conflicting temporally-scoped facts. Both are surfaced to the journalist with their validity windows intact.
- **Weight tuning:** The weights (w1–w4) and decay constants (λ, α) are initial estimates and should be validated against a labelled dataset of real leaked documents before production use.