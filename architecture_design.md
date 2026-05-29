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