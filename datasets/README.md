# Investigative Journalism Test Datasets (`en/` & `ro/`)

Two curated, real-world public investigative micro-corpora designed for both **live dashboard demos** and **reproducible dissertation evaluation** of the Automated Evidence Orchestrator (entity/triple extraction, bi-temporal validity, cross-document corroboration, contradiction detection, multimodal OCR/ASR, and probabilistic trust scoring).

| Folder | Case | Timeframe | Files | Modalities | Primary Public Sources |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `datasets/en/` | **Enron Scandal** (SPE accounting fraud, LJM/Chewco/Raptor, restatement & collapse) | 2001–2004 | 13 | PDF, TXT, EML, DOCX, CSV, PNG (OCR), MP3, MP4 | U.S. SEC EDGAR (`CIK 0001024401`), SEC Litigation Releases & Federal Complaint, U.S. House Hearing (`CHRG-107hhrg77991`), Internet Archive (Enron Rise & Fall audio, Enron commercial) |
| `datasets/ro/` | **Cazul Hexi Pharma** (diluted hospital biocides, ICECHIM lab tests, offshore Cyprus markup, Parchetul General & DNA indictments) | 2016–2018 | 13 | PDF, TXT, EML, DOCX, CSV, PNG (OCR w/ diacritics), MP3 | Romania Open Data (`data.gov.ro` — Ministry of Health 2016 hospital procurement), Internet Archive, dated Romanian press & prosecutorial reports (`hotnews.ro` WP API), Romanian Wikipedia |

## Quick Start

### 1. Use Immediately (or Re-Fetch from Primary Sources)
Both micro-corpora (~13.6 MB total) are committed directly in `datasets/en/` and `datasets/ro/` for zero-step testing after cloning. To verify provenance or re-download from the primary public sources (requires `beautifulsoup4`, `python-docx`, and `Pillow` on the host):

```bash
python scripts/fetch_datasets.py --force          # Re-download both EN and RO
python scripts/fetch_datasets.py --lang en --force
python scripts/fetch_datasets.py --lang ro --force
```

### 2. Upload via Dashboard or Run Automated Evaluation
You can drag-and-drop `datasets/en/` or `datasets/ro/` directly into the React workbench (`http://localhost:5173`), or run the end-to-end thesis evaluation harness against a running backend (`http://localhost:8000`, Python stdlib only):

```bash
# Ingest datasets/en/, poll until completion, evaluate entities/triples/contradictions/queries, save JSON+MD report:
python scripts/evaluate_dataset.py --lang en --api-url http://localhost:8000 --nuke

# Same for Romanian:
python scripts/evaluate_dataset.py --lang ro --api-url http://localhost:8000 --nuke

# Evaluate an already-ingested graph without re-uploading files:
python scripts/evaluate_dataset.py --lang en --skip-upload
```

#### CLI Flags (`scripts/evaluate_dataset.py`)
| Flag | Default | Description |
| :--- | :--- | :--- |
| `--lang {en,ro}` | *(required)* | Dataset folder (`datasets/en/` or `datasets/ro/`) to evaluate. |
| `--api-url` | `http://localhost:8000` | Base URL of the running FastAPI backend. |
| `--skip-upload` | `false` | Skip file uploads and evaluate the existing Neo4j graph state. |
| `--nuke` | `false` | Wipe PostgreSQL, Neo4j, storage, and queues via `POST /api/v1/ingest/system/nuke` before uploading. |
| `--poll-interval` | `5` | Seconds between `/api/v1/ingest/{id}` status polls. |
| `--timeout` | `1800` | Max total seconds to wait for batch ingestion + graph extraction. |
| `--min-trust` | `0.05` | `min_trust_threshold` passed to `POST /orchestration/query`. |

Reports are written to `datasets/eval_reports/` (gitignored). The runner exits with status `1` if any uploaded file fails or times out.

## Dataset Structure
- `datasets/en/*` & `datasets/ro/*` — all 26 staged evidence files (~13.6 MB total), committed directly for zero-step setup.
- `datasets/en/manifest.json` & `datasets/ro/manifest.json` — file-level provenance, URLs, licenses, MIME types, publication dates, expected `source_type` tiers, and fetch instructions.
- `datasets/en/ground_truth.json` & `datasets/ro/ground_truth.json` — expected core entities, relationship triples with bi-temporal bounds (`valid_from`, `valid_to`), corroboration clusters, deliberate cross-document contradictions, and benchmark `/orchestration/query` + `/orchestration/graph` test cases.
