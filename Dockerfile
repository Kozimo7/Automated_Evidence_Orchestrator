# Automated Evidence Orchestrator — Slim Shared Image (~300 MB)
# Shared by both FastAPI (api) and Celery (worker).
# All heavy ML (Whisper, Unstructured hi_res, PyTorch, LLM) runs on Colab GPU.

FROM python:3.12-slim-bookworm

# Lightweight Tesseract OCR for local fallback only (no CUDA, no PyTorch, no build-essential, no ffmpeg)
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
