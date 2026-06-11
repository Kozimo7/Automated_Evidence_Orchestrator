# Automated Evidence Orchestrator

This is the full **Automated Evidence Orchestration** pipeline. It features a high-performance backend ingestion module that accepts raw unstructured files (documents, images, audio, video), processes them locally to ensure data sovereignty, and normalizes them into a Unified Evidence Schema (JSON). 

It also includes a sleek, React-based frontend dashboard for uploading evidence, viewing the **Evidence Vault**, monitoring real-time metrics in the **Processing Queue**, exploring relationships dynamically in the **Graph Visualizer**, and tracking system health in the **Admin Dashboard**.

## Core Features & Implementations
- **Sequential Priority Task Processing:** File parsing and LLM-powered Graph Ingestion are chained securely via Celery Priority Queues to prevent processing bottlenecks.
- **Smart Graph Physics:** Interactive Graph Visualizer that clusters connected entities and claims dynamically around their parent source documents.
- **Cascading Deletes:** Guaranteed data sanitization. Deleting a file cascades deeply to wipe its source media (S3/Local), structured data (PostgreSQL), and network topologies (Neo4j).
- **Double-Barrel LLM Limits:** Hard-capped LLM extraction via prompt instructions and Python splicing ensures maximum efficiency and predictability.

## System Requirements
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running.
- (Optional) Postman for API testing.
- (Optional) An [AWS Account](https://aws.amazon.com/) if using S3 storage.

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

# Storage Directories (used when STORAGE_BACKEND=local)
UPLOAD_DIR=/app/storage/uploads
PROCESSED_DIR=/app/storage/processed

# Upload Limit
MAX_UPLOAD_SIZE_MB=500

# Local LLM Extraction Limits
MAX_EXTRACT_ENTITIES=15
MAX_EXTRACT_CLAIMS=15

# Whisper Configuration
WHISPER_MODEL=base
WHISPER_DEVICE=cpu
WHISPER_COMPUTE_TYPE=int8

# OCR Configuration
OCR_LANGUAGES=eng

# Storage Backend: "local" (filesystem) or "s3" (Amazon S3)
STORAGE_BACKEND=local

# AWS Configuration (required when STORAGE_BACKEND=s3)
AWS_ACCESS_KEY_ID=your-access-key-here
AWS_SECRET_ACCESS_KEY=your-secret-key-here
AWS_REGION=eu-north-1
S3_BUCKET_NAME=evidence-orchestrator
```

### 3. (Optional) Create an S3 Bucket
If you want to use S3 storage (`STORAGE_BACKEND=s3`), you must create an S3 bucket first.

#### Using the AWS CLI:
```bash
# Install the AWS CLI if you haven't already
# https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html

# Configure your credentials
aws configure
# → Enter your AWS Access Key ID, Secret Access Key, region (eu-north-1), output format (json)

# Create the bucket (eu-north-1 requires LocationConstraint)
aws s3api create-bucket \
  --bucket evidence-orchestrator \
  --region eu-north-1 \
  --create-bucket-configuration LocationConstraint=eu-north-1

# Verify it was created
aws s3 ls
```

#### Using the AWS Console:
1. Go to the [S3 Console](https://s3.console.aws.amazon.com/s3/).
2. Click **Create bucket**.
3. **Bucket name**: `evidence-orchestrator`
4. **AWS Region**: `EU (Stockholm) eu-north-1`
5. Leave all other settings as default (Block all public access = ON).
6. Click **Create bucket**.

### 4. Spin Up Docker
Build and start the application infrastructure (React Frontend, FastAPI, Celery Worker, PostgreSQL, Redis) in the background:
```bash
docker-compose up --build -d
```
*(Note: The first time you run this, it will take several minutes to download the ML libraries and Docker images).*

### 5. Initialize the Database
Because this is a completely local setup, you need to create the database tables using Alembic. Run this command once:
```bash
docker exec evidence_api alembic upgrade head
```

### 6. Access the Dashboard
Once the containers are running and the database is initialized, open your browser and navigate to:
**[http://localhost:5173](http://localhost:5173)**

From the dashboard, you can:
- **Command Center:** View quick statistics on your uploaded files.
- **Evidence Vault:** Browse, search, filter, and delete ingested evidence.
- **Processing Queue:** Monitor real-time worker logs, active Celery tasks, and throughput metrics as your files are parsed.
- **Graph Visualizer:** Dynamically explore relationships between entities, claims, and source documents using an interactive physics-based node map.
- **Admin Dashboard:** Monitor live system health for all infrastructure (PostgreSQL, Redis, Neo4j, Celery, Ollama), track total container uptimes, and view current environment settings and Ollama models.

---

## Storage Backends

The system supports two storage backends, controlled by the `STORAGE_BACKEND` environment variable:

| Backend | Setting | Description |
|---------|---------|-------------|
| **Local** | `STORAGE_BACKEND=local` | Files are stored on the local filesystem under `storage/`. Good for development. |
| **S3** | `STORAGE_BACKEND=s3` | Files are stored in an Amazon S3 bucket. Requires valid AWS credentials. |

Both the **original file** and the **processed JSON output** are stored under a consistent key structure:
```
originals/{file_type}/{evidence_id}_{filename}
processed/{file_type}/{evidence_id}.json
```

---

## Testing via the Dashboard

The easiest way to test the system is through the **Frontend Dashboard**:
1. Open **[http://localhost:5173](http://localhost:5173)**.
2. Drag and drop files directly onto the Command Center widget.
3. Switch to the **Processing Queue** tab to watch the live python worker logs and progress bars.
4. Switch to the **Evidence Vault** to view the parsed text, transcribed audio/video, and extracted document metadata.

## Testing via API (Optional)

You can also test the backend API directly using Postman or `curl`:

1. **Endpoint**: `POST http://localhost:8000/api/v1/ingest/`
2. **Body Format**: `multipart/form-data`
3. **Key**: `files` (Make sure you select the type as "File" instead of "Text").
4. **Value**: Select one or more files from your computer (e.g., PDFs, MP4s, MP3s, XLSX).

### Expected Result
The API will instantly return a `202 Accepted` response with a `PENDING` status. 
Behind the scenes, the Celery background worker will begin processing the files. 

You can watch the live processing logs via the Processing tab in the Dashboard, or via the terminal:
```bash
docker-compose logs -f worker
```

Once a file is finished, the final extracted JSON (with Smart Text Chunking) will appear in either:
- **Local mode**: your local `storage/processed/` directory.
- **S3 mode**: the S3 bucket under the `processed/` prefix.
