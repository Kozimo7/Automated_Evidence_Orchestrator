# Automated Evidence Orchestrator

The **Automated Evidence Orchestrator** is a full-stack, local-first investigative evidence pipeline. It accepts raw unstructured files (PDF, DOCX, images, spreadsheets, emails, audio, video), parses and transcribes them, normalizes the output into a Unified Evidence Schema (JSON) with SHA-256 provenance, and builds a bi-temporal **Neo4j Knowledge Graph** with vector embeddings, entity/claim extraction, and probabilistic multi-source trust scoring.

It includes a **Signal Timetable** React workbench (light-first for daytime newsrooms and bright lecture-hall projection, with an optional station-board dark theme toggle) spanning **Overview**, **Evidence Vault**, **Evidence Detail**, **Orchestrator**, **Processing Queue**, and **System Admin**.

---

## Architecture Overview

All databases, queues, and storage **always stay local** inside Docker Compose. Heavy AI inference (Whisper transcription, `unstructured` `hi_res` document OCR/parsing, LLM extraction, and embeddings) runs on a **Google Colab GPU** behind a single authenticated tunnel URL — switchable live from **System Admin** with **no Docker restart**. Text documents, digital PDFs, LLM extraction, and embeddings automatically fall back to your **local PC / host Ollama** if Colab is unreachable (audio/video transcription and scanned-PDF layout OCR require the Colab GPU worker because the slim local Docker image excludes `faster-whisper`, `ffmpeg`, and PyTorch/CUDA).

```text
React Workbench (http://localhost:5173)
        │
        ▼
FastAPI (http://localhost:8000) ──► Redis ──► Celery Worker (--pool=threads --concurrency=3)
        │                                            │
        ├─ PostgreSQL (metadata & status)            ├─ Documents / OCR:
        ├─ Neo4j (knowledge graph & 768-dim vectors) │     ├─ Colab (GPU): Unstructured hi_res + Tesseract (/parse)
        └─ Storage (local ./storage or AWS S3)       │     └─ Local fallback: pypdf (digital PDFs) / pytesseract (images) / docx / openpyxl
                                                     ├─ Audio / Video: Colab GPU Whisper large-v3-turbo (/transcribe)
                                                     └─ LLM & Embeddings: Ollama
                                                           ├─ Colab (GPU): gemma4:26b + embeddinggemma-2
                                                           └─ Local fallback: host Ollama (mistral + embeddinggemma-2)
```

## Core Features
- **Hybrid Compute (Local CPU ↔ Colab GPU):** Toggle dynamically in **System Admin** via Redis (`GET/PUT /api/v1/admin/compute-settings` + live `Test Connection`). Auto-falls back to local CPU/Ollama when no Colab URL is configured or if the tunnel disconnects.
- **Sequential Priority Task Processing & Live 4-Stage Progress:** File parsing and LLM-powered Graph Ingestion are chained via Celery queues, surfacing live `%` progress and stage tracking (`Parse → LLM → Embed → Neo4j`) plus one-click **Retry** (`POST /api/v1/ingest/{id}/retry`) for failed or stuck files.
- **Bi-Temporal GraphRAG Orchestrator:** Interactive force-directed knowledge graph with entity/document fuzzy search, node-class filters (`Entity`, `Document`, `Claim`, `Chunk`), bi-temporal `As of Date`, `Hop Depth (1–3)`, `Min Trust` threshold, zoom/fit controls, and a side inspector switching between Investigation Summary (`1 - ∏(1 - T(eᵢ))` confidence + ranked evidence chain) and individual node provenance.
- **Evidence Vault & Tabbed Inspection:** Dense table view with optional card-grid toggle, copyable SHA-256 digests, and split-pane Evidence Detail pairing original media previews with tabbed `Transcript`, expandable `Chunks`, clickable `Entities & Claims`, and `Metadata`.
- **Cascading Deletes & Guarded System Wipe:** Deleting a file cascades across file storage (S3/local), PostgreSQL, and Neo4j. Full system sanitization lives in a guarded **Danger Zone** inside **System Admin** requiring explicit confirmation (`"permanently delete"`).
- **Capped LLM Extraction & Slim Local Docker (~300 MB):** Hard-capped entity/claim extraction limits keep outputs predictable, while `api` and `worker` share one lightweight image with zero PyTorch/CUDA when heavy AI/ML runs on Colab GPU.

---

## Frontend UI & Design System

The frontend (`frontend/`) is built with React, Vite, vanilla CSS custom properties, and a custom inline SVG icon set (zero external CSS frameworks or emoji icons).

- **Visual System:** Documented in [DESIGN.md](DESIGN.md); product truth and workflows are documented in [PRODUCT.md](PRODUCT.md).
- **Light-First + Dark Mode:** Defaults to a high-contrast Daylight Enamel palette (`#F6F7F8` / `#FFFFFF`) with a fixed Railway Graphite navigation rail (`#1C2127`) and live `/health/services` indicator; includes a persistent Light/Dark mode toggle synced across tabs.
- **Accessible Native Primitives:** All destructive confirmations use native `<dialog>` modals and non-blocking toast notifications rather than browser `alert()` / `window.confirm()`.

---

## System Requirements
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running.
- [Ollama](https://ollama.com/) installed on your host machine (used for Local mode and as automatic fallback).
- **Google Colab** (L4 or A100 GPU recommended for `gemma4:26b`; T4 works with smaller models such as `qwen2.5:14b`) — required for audio/video transcription and scanned-PDF layout OCR, optional for text/digital-PDF pipelines.
- *(Optional)* An [AWS Account](https://aws.amazon.com/) if using S3 storage (`STORAGE_BACKEND=s3`).

---

## Quick Start

### 1. Clone the Repository
```bash
git clone https://github.com/Kozimo7/Automated_Evidence_Orchestrator.git
cd Automated_Evidence_Orchestrator
```

### 2. Pull Local Ollama Models (for Local mode / fallback)
```bash
ollama pull mistral
ollama pull embeddinggemma-2
```

### 3. Create the `.env` File
`.env` is gitignored. Create `.env` in the repository root:

```env
# PostgreSQL (Docker overrides host to 'postgres' automatically)
DATABASE_URL=postgresql+asyncpg://evidence_user:evidence_pass@localhost:5432/evidence_db

# Redis (Docker overrides host to 'redis' automatically)
REDIS_URL=redis://localhost:6379/0

# Local file storage (used when STORAGE_BACKEND=local)
UPLOAD_DIR=./storage/uploads
PROCESSED_DIR=./storage/processed

# Upload limit (MB)
MAX_UPLOAD_SIZE_MB=500

# Local Whisper transcription settings
WHISPER_MODEL=base
WHISPER_DEVICE=cpu
WHISPER_COMPUTE_TYPE=int8

# OCR settings
OCR_LANGUAGES=eng

# Storage Backend: "local" or "s3"
STORAGE_BACKEND=local

# AWS (required only when STORAGE_BACKEND=s3)
AWS_ACCESS_KEY_ID=your-access-key-here
AWS_SECRET_ACCESS_KEY=your-secret-key-here
AWS_REGION=eu-north-1
S3_BUCKET_NAME=evidence-orchestrator

# Neo4j (Knowledge Graph)
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=evidence_pass
NEO4J_DATABASE=neo4j

# Local Ollama (used in local mode & as fallback)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=mistral
OLLAMA_EMBEDDING_MODEL=embeddinggemma-2

# Vector Search (must match embedding model output dim; 768 for embeddinggemma-2)
VECTOR_INDEX_DIMENSION=768

# LLM Extraction Limits
MAX_EXTRACT_ENTITIES=15
MAX_EXTRACT_CLAIMS=15

# Compute Mode (Colab GPU by default, auto-fallback to local CPU/Ollama)
COMPUTE_MODE=colab
COLAB_URL=
COLAB_AUTH_TOKEN=
COLAB_OLLAMA_MODEL=gemma4:26b
COLAB_FALLBACK_TO_LOCAL=true
```

> **Note:** Leaving `COLAB_URL` empty works cleanly for text, office files, images, digital PDFs, LLM extraction, and embeddings (via local fallback). Start `colab_gpu_worker.ipynb` for audio/video transcription and scanned-PDF layout OCR.

### 4. Build and Start Docker
Make sure **Docker Desktop** and **Ollama** are running, then build and start all 6 services:

```bash
docker compose up --build -d
```
*(First build takes a few minutes while downloading images and Python dependencies.)*

### 5. Initialize the Database (once)
Run Alembic migrations after the containers are up:

```bash
docker exec evidence_api alembic upgrade head
```

---

## Optional: Colab GPU Offload (`colab_gpu_worker.ipynb`)

Offload **document OCR/parsing**, **Whisper transcription**, **LLM extraction**, and **embeddings** to a Google Colab GPU while keeping all databases and storage local.

### Default L4 / A100 GPU Models
| Component | Model | Approx. VRAM |
|---|---|---|
| **LLM** | `gemma4:26b` *(or `qwen2.5:14b` on T4 16 GB)* | ~16–18 GB *(~9 GB for 14B)* |
| **Embeddings** | `embeddinggemma-2` (768-dim) | ~0.6 GB |
| **Audio / Video** | `large-v3-turbo` (`cuda` / `float16`) | ~1.6 GB |

*(Keep embeddings on a 768-dim model such as `embeddinggemma-2` unless you also update `VECTOR_INDEX_DIMENSION` and recreate the Neo4j vector index.)*

### Zero-Pasting Setup (Recommended, uses ngrok static domain)
1. Create a free account at [dashboard.ngrok.com](https://dashboard.ngrok.com):
   - Copy your **Authtoken** (*Your Authtoken*).
   - Claim a free **Static Domain** (*Cloud Edge → Domains*, e.g. `your-name.ngrok-free.dev`).
2. Upload `colab_gpu_worker.ipynb` to [colab.research.google.com](https://colab.research.google.com).
3. Select **Runtime → Change runtime type → L4 / A100 GPU → Save** *(or T4 if using a smaller model)*.
4. Open **Secrets** in Colab's left sidebar, add these 3 secrets, and toggle **Notebook access ON** for each:
   - `NGROK_AUTHTOKEN` — your ngrok authtoken
   - `NGROK_DOMAIN` — your static domain (without `https://`)
   - `AUTH_TOKEN` — any strong secret string you pick
5. Put the matching values in your local `.env` once:
   ```env
   COMPUTE_MODE=colab
   COLAB_URL=https://your-name.ngrok-free.dev
   COLAB_AUTH_TOKEN=<same secret as Colab AUTH_TOKEN>
   COLAB_OLLAMA_MODEL=gemma4:26b
   COLAB_FALLBACK_TO_LOCAL=true
   ```
6. Click **Runtime → Run all**. Wait until Cell 6 prints **`READY (Static ngrok domain — zero pasting needed!)`**, and keep the tab open while using the app.

*(If ngrok secrets are not set, Cell 6 falls back to a temporary `cloudflared` quick-tunnel — just paste the printed URL and token into **http://localhost:5173/admin → Compute Mode**.)*

> **Note:** ngrok requests from the backend automatically send `ngrok-skip-browser-warning: true` to bypass ngrok's free-tier interstitial page.

---

## Quick Command Reference

| Action | Command |
|---|---|
| **Just start (no rebuild)** | `docker compose up -d` |
| **Rebuild & start (after `Dockerfile` / `requirements.txt` changes)** | `docker compose up --build -d` |
| **Rebuild shared app image & restart worker** | `docker compose build api && docker compose up -d worker` |
| **Stop containers (keeps data/volumes)** | `docker compose down` |
| **Check running containers** | `docker compose ps` |
| **Apply DB migrations** | `docker exec evidence_api alembic upgrade head` |
| **Check current DB migration** | `docker exec evidence_api alembic current` |
| **Tail worker logs** | `docker compose logs -f worker` |
| **Tail API logs** | `docker compose logs -f api` |
| **Pull local Ollama models** | `ollama pull mistral` and `ollama pull embeddinggemma-2` |
| **Run frontend standalone** | `cd frontend && npm ci && npm run dev` |

---

## Useful Localhost Links

| Link | What it does |
|---|---|
| [http://localhost:5173](http://localhost:5173) | **Overview & Evidence Dispatch** — intake drop bay, metric strip, recent docket & graph summary |
| [http://localhost:5173/files](http://localhost:5173/files) | **Evidence Vault** — table/card views, search/filters, live 4-stage pipeline progress, retry & SHA-256 copy |
| [http://localhost:5173/orchestrator](http://localhost:5173/orchestrator) | **Evidence Orchestrator** — interactive bi-temporal GraphRAG canvas, date/depth/trust filters & dossier inspector |
| [http://localhost:5173/processing](http://localhost:5173/processing) | **Processing Queue** — live Celery task progress tracks & worker log stream |
| [http://localhost:5173/admin](http://localhost:5173/admin) | **System Admin** — service health & uptimes, **Local / Colab (GPU)** toggle, live API latency probes, models & Danger Zone |
| [http://localhost:8000/docs](http://localhost:8000/docs) | **FastAPI Swagger UI** — interactive API docs & manual testing |
| [http://localhost:8000/health/services](http://localhost:8000/health/services) | **Service Health JSON** — live status for FastAPI, PostgreSQL, Redis, Neo4j, Celery, Ollama, Colab GPU & Storage |
| [http://localhost:8000/api/v1/admin/compute-settings](http://localhost:8000/api/v1/admin/compute-settings) | **Compute Settings JSON** — active mode, Colab URL, & model (token masked) |
| [http://localhost:8000/api/v1/ingest/worker-status](http://localhost:8000/api/v1/ingest/worker-status) | **Worker Status JSON** — active tasks & raw worker logs |
| [http://localhost:7474](http://localhost:7474) | **Neo4j Browser** — inspect the graph DB (`neo4j` / `evidence_pass`, `bolt://localhost:7687`) |
| [http://localhost:11434](http://localhost:11434) | **Local Ollama API** — host Ollama server used in local mode & fallback |

---

## Storage Backends

Controlled by `STORAGE_BACKEND` in `.env`:

| Backend | Setting | Description |
|---|---|---|
| **Local** | `STORAGE_BACKEND=local` | Stores files under `storage/` on your machine. |
| **S3** | `STORAGE_BACKEND=s3` | Stores files in an Amazon S3 bucket (requires AWS credentials and an existing bucket). |

Both backends use the same key layout:
```text
originals/{file_type}/{evidence_id}_{filename}
processed/{file_type}/{evidence_id}.json
```

---

## Testing

### Via the Workbench
1. Open [http://localhost:5173](http://localhost:5173).
2. Drag and drop files onto the **Overview** intake drop zone.
3. Track live 4-stage progress (`Parse → LLM → Embed → Neo4j`) in [Evidence Vault](http://localhost:5173/files) or watch worker logs in [Processing Queue](http://localhost:5173/processing).
4. Open any record to view the original exhibit beside tabbed `Transcript`, expandable `Chunks`, `Entities & Claims`, and copyable SHA-256 `Metadata`, or explore relationships and trust scores in [Orchestrator](http://localhost:5173/orchestrator).
5. Manage Local CPU vs. Colab GPU routing, test tunnel connectivity, and check live API latencies in [System Admin](http://localhost:5173/admin).

### Via API
- **Endpoint:** `POST http://localhost:8000/api/v1/ingest/`
- **Body:** `multipart/form-data` with key `files` (type: File)
- Returns `202 Accepted` (`PENDING`) immediately while the Celery worker processes files in the background.

---

## Test Datasets & Evaluation

Two curated, real-world public investigative micro-corpora are configured under `datasets/` for live demos and reproducible evaluation (entity/triple extraction, bi-temporal queries, corroboration, contradictions, multimodal OCR/ASR, and trust scoring):

| Folder | Case | Files | Modalities |
| :--- | :--- | :---: | :--- |
| `datasets/en/` | **Enron Scandal (2001–2004)** — SEC EDGAR filings, SEC complaints/litigation releases, Congressional hearing records, Archive.org audio/video | 13 (~10.4 MB) | PDF, TXT, EML, DOCX, CSV, PNG (OCR), MP3, MP4 |
| `datasets/ro/` | **Cazul Hexi Pharma (2016–2018)** — `data.gov.ro` 2016 hospital procurement CSV, archived PDF, dated HotNews/RISE/ICECHIM/DNA reports, scanned Romanian OCR exhibit, Romanian audio | 13 (~3.2 MB) | PDF, TXT, EML, DOCX, CSV, PNG (OCR), MP3 |

Both micro-corpora (~13.6 MB total) are committed directly in `datasets/en/` and `datasets/ro/` alongside `manifest.json` and `ground_truth.json` for zero-step setup after cloning (only generated `datasets/eval_reports/` are gitignored).

### 1. (Optional) Re-Fetch or Refresh the Datasets from Source
```bash
# Requires beautifulsoup4, python-docx, Pillow on the host if re-fetching:
python scripts/fetch_datasets.py --force          # Re-download both datasets/en/ and datasets/ro/
python scripts/fetch_datasets.py --lang en --force
python scripts/fetch_datasets.py --lang ro --force
```

### 2. Run the Automated Evaluation Harness
With the backend running (`http://localhost:8000`), batch-upload a corpus, wait for Celery/Neo4j completion, and generate JSON + Markdown benchmark reports in `datasets/eval_reports/` (stdlib-only, no extra host dependencies):
```bash
python scripts/evaluate_dataset.py --lang en --api-url http://localhost:8000 --nuke
python scripts/evaluate_dataset.py --lang ro --api-url http://localhost:8000 --nuke
```

See [datasets/README.md](datasets/README.md) for full dataset provenance, ground-truth details, and all CLI flags (`--skip-upload`, `--nuke`, `--poll-interval`, `--timeout`, `--min-trust`).
