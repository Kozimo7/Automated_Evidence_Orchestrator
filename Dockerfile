
# Automated Evidence Orchestrator — Worker Image
# Includes all system deps for document processing and audio transcription.
# Used by both the FastAPI api and Celery worker services.
#
# NOTE: Uses Python 3.12 inside the container for maximum AI-library
# compatibility (unstructured, faster-whisper, CTranslate2).

FROM python:3.12-slim-bookworm

# ── System dependencies ──────────────────────────────────────────
RUN apt-get update && apt-get install -y --no-install-recommends \
    # OCR
    tesseract-ocr \
    tesseract-ocr-eng \
    # PDF rendering
    poppler-utils \
    # File-type detection
    libmagic1 \
    # Audio/video processing
    ffmpeg \
    # Build tools for C extensions
    build-essential \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# ── Python dependencies (cached layer) ──────────────────────────
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ── Application code ────────────────────────────────────────────
COPY . .

# ── Default command (overridden per service in docker-compose) ──
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
