# Automated Evidence Orchestrator

This is the **Ingestion & Normalisation Module** of the Automated Evidence Orchestration pipeline. It accepts raw unstructured files (documents, images, audio, video), processes them locally to ensure data sovereignty, and normalizes them into a Unified Evidence Schema (JSON).

## System Requirements
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running.
- (Optional) Postman for API testing.

## How to Run the Project Locally

### 1. Clone the Repository
Clone the project to your local machine and open the directory in your terminal.

### 2. Environment Configuration
The `.env` file is excluded from version control for security. You must create one manually in the root directory:
1. Create a new file named `.env`.
2. Paste the following default configuration inside:

```env
# PostgreSQL
DATABASE_URL=postgresql+asyncpg://evidence_user:evidence_pass@postgres:5432/evidence_db

# Redis
REDIS_URL=redis://redis:6379/0

# Storage Directories
UPLOAD_DIR=/app/storage/uploads
PROCESSED_DIR=/app/storage/processed

# Upload Limit
MAX_UPLOAD_SIZE_MB=500

# Whisper Configuration
WHISPER_MODEL=base
WHISPER_DEVICE=cpu
WHISPER_COMPUTE_TYPE=int8

# OCR Configuration
OCR_LANGUAGES=eng
```

### 3. Spin Up Docker
Build and start the application infrastructure (FastAPI, Celery Worker, PostgreSQL, Redis) in the background:
```bash
docker-compose up --build -d
```
*(Note: The first time you run this, it will take several minutes to download the ML libraries and Docker images).*

### 4. Initialize the Database
Because this is a completely local setup, you need to create the database tables using Alembic. Run this command once:
```bash
docker exec evidence_api alembic upgrade head
```

---

## How to Test the API

You can test the system using Postman or `curl`.

1. **Endpoint**: `POST http://localhost:8000/api/v1/ingest/`
2. **Body Format**: `multipart/form-data`
3. **Key**: `files` (Make sure you select the type as "File" instead of "Text").
4. **Value**: Select one or more files from your computer (e.g., PDFs, MP4s, MP3s, XLSX).

### Expected Result
The API will instantly return a `202 Accepted` response with a `PENDING` status. 
Behind the scenes, the Celery background worker will begin processing the files. 

You can watch the live processing logs by running:
```bash
docker-compose logs -f worker
```

Once a file is finished, the final extracted JSON (with Smart Text Chunking) will appear inside your local `storage/processed/` directory.
