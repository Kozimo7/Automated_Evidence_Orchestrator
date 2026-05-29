"""
Document processor — PDFs, images, DOCX, etc.

Uses Unstructured.io with hi_res strategy + Tesseract OCR.
"""

import logging

from app.core.config import get_settings
from app.ingestion.processors.base import BaseProcessor, ProcessingResult

logger = logging.getLogger(__name__)
settings = get_settings()


class DocumentProcessor(BaseProcessor):
    """Extracts text and metadata from documents and images via Unstructured + Tesseract."""

    def extract(self, file_path: str, mime_type: str) -> ProcessingResult:
        from unstructured.partition.auto import partition
        from unstructured.chunking.title import chunk_by_title
        import unstructured

        logger.info("Partitioning document (strategy=hi_res): %s", file_path)

        elements = partition(
            filename=file_path,
            strategy="hi_res",
            ocr_languages=settings.OCR_LANGUAGES,
        )

        # ── Group elements by page ───────────────────────────────
        pages_dict: dict[int, list[str]] = {}
        all_text: list[str] = []
        collected_meta: dict = {}

        for element in elements:
            text = str(element).strip()
            if not text:
                continue

            all_text.append(text)

            page_num = getattr(element.metadata, "page_number", None) or 1
            pages_dict.setdefault(page_num, []).append(text)

            # Grab metadata from the first element that carries it
            if not collected_meta:
                em = element.metadata
                collected_meta = {
                    "author": getattr(em, "author", None),
                    "creation_date": getattr(em, "date", None),
                    "language": settings.OCR_LANGUAGES.split(",")[0],
                }

        pages = [
            {"page_number": num, "text": "\n".join(texts)}
            for num, texts in sorted(pages_dict.items())
        ]

        content = "\n\n".join(all_text)

        # ── Smart Semantic Chunking ──────────────────────────────────
        logger.info("Chunking elements semantically (chunk_by_title)...")
        chunked_elements = chunk_by_title(elements)
        chunks = []
        for i, chunk in enumerate(chunked_elements, start=1):
            chunk_text = str(chunk).strip()
            if not chunk_text:
                continue
            chunks.append({
                "chunk_id": i,
                "text": chunk_text,
                "metadata": {
                    "page_number": getattr(chunk.metadata, "page_number", None) or 1
                }
            })
        import importlib.metadata
        try:
            tool_version = importlib.metadata.version("unstructured")
        except Exception:
            tool_version = "unknown"

        if not collected_meta:
            collected_meta = {"author": None, "creation_date": None, "language": "en"}

        logger.info(
            "Extracted %d pages, %d chars from %s",
            len(pages), len(content), file_path,
        )

        return ProcessingResult(
            content=content,
            pages=pages,
            chunks=chunks,
            metadata=collected_meta,
            tool_name=f"unstructured-v{tool_version}+tesseract",
            processing_action="OCR_COMPLETED",
        )
