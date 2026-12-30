# Automated Evidence Orchestrator

The **Automated Evidence Orchestrator** is a full-stack investigative evidence pipeline. It accepts raw unstructured files (PDF, DOCX, images, spreadsheets, audio, video), parses and transcribes them, normalizes the output into a Unified Evidence Schema (JSON), and builds a searchable **Neo4j Knowledge Graph** with vector embeddings and claim/entity extraction.

It includes a React dashboard for uploading evidence, browsing the **Evidence Vault**, monitoring the **Processing Queue**, exploring the **Graph Visualizer**, and managing infrastructure & compute modes in **System Admin**.

---

## Architecture Overview

All databases, queues, and storage **always stay local** inside Docker Compose. Heavy AI inference (Whisper transcription, GPU layout OCR, LLM extraction, embeddings) runs on a **Google Colab GPU** behind a single authenticated tunnel URL — switchable live from the Admin UI with **no Docker restart**. Text documents, digital PDFs, LLM extraction, and embeddings automatically fall back to your **local PC / host Ollama** if Colab is unreachable (audio/video transcription and scanned-PDF layout OCR require the Colab GPU worker because the slim local Docker image excludes `faster-whisper`, `ffmpeg`, and PyTorch/CUDA).

```text
React Dashboard (http://localhost:5173)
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
- **Hybrid Compute (Local CPU ↔ Colab GPU):** Toggle dynamically in **System Admin** via Redis. Digital documents, LLM extraction, and embeddings auto-fall back to local CPU/host Ollama when no Colab URL is configured or if the tunnel disconnects; audio/video transcription and scanned-PDF layout OCR run on Colab GPU.
- **Per-File Live Progress & Retry:** Tracks 4-stage ingestion progress (`GET /api/v1/ingest/{id}/progress`) and supports retrying failed/pending files (`POST /api/v1/ingest/{id}/retry`) directly from the UI.
- **Combined Single-Call LLM Extraction & Threaded Worker:** Extracts triples and claims in a single LLM call per chunk and runs Celery with `--pool=threads --concurrency=3`.
- **Interactive Graph Visualizer:** Physics-based graph exploring relationships between documents, chunks, entities, and claims.
- **Cascading Deletes:** Deleting a file removes its source media (S3/local), PostgreSQL record, and Neo4j graph nodes.
- **Capped LLM Extraction:** Hard-capped entity/claim extraction limits keep outputs predictable.
- **Slim Local Docker (~300 MB, builds once):** `api` and `worker` share one lightweight image with zero PyTorch/CUDA; all heavy AI/ML (`unstructured` `hi_res`, `faster-whisper`, Ollama LLM) runs on Colab GPU.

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
*(First build takes a few minutes while downloading images and Python ML dependencies.)*

### 5. Initialize the Database (once)
Run Alembic migrations after the containers are up:

```bash
docker exec evidence_api alembic upgrade head
```

---

## Optional: Colab GPU Offload (`colab_gpu_worker.ipynb`)

Offload **Whisper transcription**, **LLM extraction**, and **embeddings** to a Google Colab GPU while keeping all databases and storage local.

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
4. Open **Secrets (🔑)** in Colab's left sidebar, add these 3 secrets, and toggle **Notebook access ON** for each:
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

---

## Useful Localhost Links

| Link | What it does |
|---|---|
| [http://localhost:5173](http://localhost:5173) | **Dashboard (Frontend UI)** — Command Center & file upload |
| [http://localhost:5173/files](http://localhost:5173/files) | **Evidence Vault** — browse, search, view, and delete ingested files |
| [http://localhost:5173/processing](http://localhost:5173/processing) | **Processing Queue** — live Celery worker logs & progress |
| [http://localhost:5173/orchestrator](http://localhost:5173/orchestrator) | **Graph Visualizer** — interactive knowledge graph explorer |
| [http://localhost:5173/admin](http://localhost:5173/admin) | **System Admin** — service health, models, & **Local / Colab (GPU)** toggle |
| [http://localhost:8000/docs](http://localhost:8000/docs) | **FastAPI Swagger UI** — interactive API docs & manual testing |
| [http://localhost:8000/health/services](http://localhost:8000/health/services) | **Service Health JSON** — live status for every backing service |
| [http://localhost:8000/api/v1/admin/compute-settings](http://localhost:8000/api/v1/admin/compute-settings) | **Compute Settings JSON** — active mode, Colab URL, & model (token masked) |
| [http://localhost:8000/api/v1/ingest/worker-status](http://localhost:8000/api/v1/ingest/worker-status) | **Worker Status JSON** — active tasks & raw worker logs |
| [http://localhost:7474](http://localhost:7474) | **Neo4j Browser** — inspect the graph DB (`neo4j` / `evidence_pass`, `bolt://localhost:7687`) |
| [http://localhost:11434](http://localhost:11434) | **Local Ollama API** — host Ollama server used as fallback |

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

### Via the Dashboard
1. Open [http://localhost:5173](http://localhost:5173).
2. Drag and drop files onto the **Command Center** drop zone.
3. Watch live progress in [Processing Queue](http://localhost:5173/processing).
4. Inspect parsed text/transcripts in [Evidence Vault](http://localhost:5173/files) and relationships in [Graph Visualizer](http://localhost:5173/orchestrator).

### Via API
- **Endpoint:** `POST http://localhost:8000/api/v1/ingest/`
- **Body:** `multipart/form-data` with key `files` (type: File)
- Returns `202 Accepted` (`PENDING`) immediately while the Celery worker processes files in the background.
