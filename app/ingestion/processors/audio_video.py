"""
Audio / video processor — transcription via faster-whisper.

Supports two compute modes controlled dynamically via Redis (Admin UI):
  - local: runs faster-whisper locally on CPU/int8 (model cached per worker).
  - colab: sends media to the unified Colab GPU tunnel (/transcribe), with
           automatic fallback to local CPU if enabled and Colab is unreachable.
"""

import logging
import os
import threading

import httpx

from app.core.compute_settings import build_colab_headers, get_compute_settings, should_use_colab
from app.core.config import get_settings
from app.ingestion.processors.base import BaseProcessor, ProcessingResult

logger = logging.getLogger(__name__)
settings = get_settings()

# Module-level model cache (one per Celery worker process)
_model = None
_model_lock = threading.Lock()


def _get_model():
    """Lazy-load local Whisper model (only available if faster-whisper is installed)."""
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                try:
                    from faster_whisper import WhisperModel
                except ImportError as exc:
                    raise RuntimeError(
                        "Colab GPU is unreachable and faster-whisper is not installed in the slim local container. "
                        "Start colab_gpu_worker.ipynb and retry."
                    ) from exc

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


def _build_chunks(pages: list[dict], target_chars: int = 2500) -> list[dict]:
    """Group timestamped segments into semantic chunks (~2500 chars)."""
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

        if sum(len(t) for t in current_chunk_text) > target_chars:
            chunks.append({
                "chunk_id": chunk_id,
                "text": " ".join(current_chunk_text),
                "metadata": {
                    "start_time": current_chunk_start,
                    "end_time": current_chunk_end,
                },
            })
            chunk_id += 1
            current_chunk_text = []
            current_chunk_start = None

    if current_chunk_text:
        chunks.append({
            "chunk_id": chunk_id,
            "text": " ".join(current_chunk_text),
            "metadata": {
                "start_time": current_chunk_start,
                "end_time": current_chunk_end,
            },
        })
    return chunks


class AudioVideoProcessor(BaseProcessor):
    """Transcribes audio and video files using local faster-whisper or Colab GPU."""

    def _extract_colab(self, file_path: str, mime_type: str, cfg: dict) -> ProcessingResult:
        url = f"{cfg['colab_url']}/transcribe"
        headers = build_colab_headers(cfg["colab_auth_token"])
        filename = os.path.basename(file_path)

        logger.info("Sending %s to Colab GPU transcriber: %s", filename, url)
        with open(file_path, "rb") as f:
            resp = httpx.post(
                url,
                files={"file": (filename, f, mime_type or "application/octet-stream")},
                headers=headers,
                timeout=600.0,
            )
        resp.raise_for_status()
        data = resp.json()

        raw_segments = data.get("segments", [])
        segment_texts: list[str] = []
        pages: list[dict] = []

        for i, seg in enumerate(raw_segments, 1):
            text = str(seg.get("text", "")).strip()
            if not text:
                continue
            segment_texts.append(text)
            pages.append({
                "page_number": i,
                "text": text,
                "start_time": round(float(seg.get("start", 0.0)), 2),
                "end_time": round(float(seg.get("end", 0.0)), 2),
            })

        content = (data.get("text") or " ".join(segment_texts)).strip()
        chunks = _build_chunks(pages)

        duration = data.get("duration")
        lang_prob = data.get("language_probability")
        detected_lang = data.get("language", "en")
        whisper_model = data.get("model", "colab-gpu")

        metadata = {
            "author": None,
            "creation_date": None,
            "language": detected_lang,
            "duration_seconds": round(float(duration), 2) if duration is not None else None,
            "language_probability": round(float(lang_prob), 3) if lang_prob is not None else None,
            "compute_backend": "colab_gpu",
            "gpu": data.get("gpu"),
        }

        logger.info(
            "Colab transcribed %d segments, %d chars, lang=%s (model=%s) from %s",
            len(pages), len(content), detected_lang, whisper_model, file_path,
        )

        return ProcessingResult(
            content=content,
            pages=pages,
            chunks=chunks,
            metadata=metadata,
            tool_name=f"faster-whisper-{whisper_model}-colab-gpu",
            processing_action="TRANSCRIPTION_COMPLETED",
        )

    def _extract_local(self, file_path: str, mime_type: str) -> ProcessingResult:
        model = _get_model()

        logger.info("Transcribing locally: %s", file_path)
        segments_iter, info = model.transcribe(file_path, beam_size=5)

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
        chunks = _build_chunks(pages)

        detected_lang = getattr(info, "language", "en")
        duration = getattr(info, "duration", None)

        metadata = {
            "author": None,
            "creation_date": None,
            "language": detected_lang,
            "duration_seconds": round(duration, 2) if duration else None,
            "language_probability": round(info.language_probability, 3) if hasattr(info, "language_probability") else None,
            "compute_backend": "local_cpu",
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

    def extract(self, file_path: str, mime_type: str) -> ProcessingResult:
        cfg = get_compute_settings()
        if should_use_colab(cfg):
            try:
                return self._extract_colab(file_path, mime_type, cfg)
            except Exception as exc:
                if cfg["fallback_to_local"]:
                    logger.warning(
                        "Colab GPU transcription failed (%s) — falling back to local CPU.",
                        exc,
                    )
                    return self._extract_local(file_path, mime_type)
                raise
        elif cfg["compute_mode"] == "colab" and not cfg["colab_url"]:
            if cfg["fallback_to_local"]:
                logger.info(
                    "Compute mode is Colab, but no COLAB_URL is configured yet — falling back to local CPU."
                )
            else:
                raise RuntimeError("Compute mode is set to 'colab', but COLAB_URL is not configured.")

        return self._extract_local(file_path, mime_type)
