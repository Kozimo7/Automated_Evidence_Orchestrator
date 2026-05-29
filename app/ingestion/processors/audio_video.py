"""
Audio / video processor — transcription via faster-whisper.

The Whisper model is loaded once per worker process and cached.
First load may trigger a model download (~150 MB for 'base').
"""

import logging

from app.core.config import get_settings
from app.ingestion.processors.base import BaseProcessor, ProcessingResult

logger = logging.getLogger(__name__)
settings = get_settings()

# Module-level model cache (one per Celery worker process)
_model = None


def _get_model():
    """Lazy-load the Whisper model (downloaded on first use)."""
    global _model
    if _model is None:
        from faster_whisper import WhisperModel

        logger.info(
            "Loading Whisper model=%s device=%s compute_type=%s "
            "(first load may download the model — this is normal)",
            settings.WHISPER_MODEL,
            settings.WHISPER_DEVICE,
            settings.WHISPER_COMPUTE_TYPE,
        )
        _model = WhisperModel(
            settings.WHISPER_MODEL,
            device=settings.WHISPER_DEVICE,
            compute_type=settings.WHISPER_COMPUTE_TYPE,
        )
    return _model


class AudioVideoProcessor(BaseProcessor):
    """Transcribes audio and video files using faster-whisper."""

    def extract(self, file_path: str, mime_type: str) -> ProcessingResult:
        import faster_whisper

        model = _get_model()

        logger.info("Transcribing: %s", file_path)
        segments_iter, info = model.transcribe(file_path, beam_size=5)

        # ── Collect segments ─────────────────────────────────────
        segment_texts: list[str] = []
        pages: list[dict] = []

        for i, segment in enumerate(segments_iter, 1):
            text = segment.text.strip()
            if not text:
                continue
            segment_texts.append(text)
            pages.append({
                "page_number": i,
                "text": text,
                "start_time": round(segment.start, 2),
                "end_time": round(segment.end, 2),
            })

        content = " ".join(segment_texts)

        # ── Smart Semantic Chunking ──────────────────────────────────
        logger.info("Grouping segments into semantic chunks (~1000 chars)...")
        chunks = []
        current_chunk_text = []
        current_chunk_start = None
        current_chunk_end = None
        chunk_id = 1

        for page in pages:
            if current_chunk_start is None:
                current_chunk_start = page["start_time"]
            
            current_chunk_text.append(page["text"])
            current_chunk_end = page["end_time"]
            
            # If the chunk gets big enough, seal it
            if sum(len(t) for t in current_chunk_text) > 1000:
                chunks.append({
                    "chunk_id": chunk_id,
                    "text": " ".join(current_chunk_text),
                    "metadata": {
                        "start_time": current_chunk_start,
                        "end_time": current_chunk_end
                    }
                })
                chunk_id += 1
                current_chunk_text = []
                current_chunk_start = None

        # Add any remaining text as the last chunk
        if current_chunk_text:
            chunks.append({
                "chunk_id": chunk_id,
                "text": " ".join(current_chunk_text),
                "metadata": {
                    "start_time": current_chunk_start,
                    "end_time": current_chunk_end
                }
            })
        detected_lang = getattr(info, "language", "en")
        duration = getattr(info, "duration", None)

        metadata = {
            "author": None,
            "creation_date": None,
            "language": detected_lang,
            "duration_seconds": round(duration, 2) if duration else None,
            "language_probability": round(info.language_probability, 3) if hasattr(info, "language_probability") else None,
        }

        import importlib.metadata
        try:
            tool_version = importlib.metadata.version("faster-whisper")
        except Exception:
            tool_version = "unknown"

        logger.info(
            "Transcribed %d segments, %d chars, lang=%s from %s",
            len(pages), len(content), detected_lang, file_path,
        )

        return ProcessingResult(
            content=content,
            pages=pages,
            chunks=chunks,
            metadata=metadata,
            tool_name=f"faster-whisper-v{tool_version}",
            processing_action="TRANSCRIPTION_COMPLETED",
        )
