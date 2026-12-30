"""
Document processor — PDFs, images, DOCX, XLSX, TXT/CSV.

Default mode (Colab GPU): sends the file to {colab_url}/parse where Unstructured
runs strategy="hi_res" with GPU layout detection + Tesseract OCR.
Fallback mode (Local): uses lightweight native parsers (pypdf, pytesseract,
python-docx, openpyxl, plain text) so local Docker needs zero PyTorch/CUDA.
"""

import logging
import os
from pathlib import Path

import httpx

from app.core.compute_settings import build_colab_headers, get_compute_settings, should_use_colab
from app.core.config import get_settings
from app.ingestion.processors.base import BaseProcessor, ProcessingResult

logger = logging.getLogger(__name__)
settings = get_settings()


def _chunk_pages(pages: list[dict], target_chars: int = 2500) -> list[dict]:
    """Group page text into ~2500-char semantic chunks."""
    chunks: list[dict] = []
    buf: list[str] = []
    buf_len = 0
    chunk_page = 1
    chunk_id = 1

    for page in pages:
        page_num = page.get("page_number", 1)
        for para in str(page.get("text", "")).splitlines():
            para = para.strip()
            if not para:
                continue
            if not buf:
                chunk_page = page_num
            buf.append(para)
            buf_len += len(para)
            if buf_len >= target_chars:
                chunks.append({
                    "chunk_id": chunk_id,
                    "text": "\n".join(buf),
                    "metadata": {"page_number": chunk_page},
                })
                chunk_id += 1
                buf, buf_len = [], 0

    if buf:
        chunks.append({
            "chunk_id": chunk_id,
            "text": "\n".join(buf),
            "metadata": {"page_number": chunk_page},
        })
    return chunks


_LOCAL_FAST_EXTS = {".txt", ".csv", ".docx", ".xlsx", ".xlsm", ".md", ".json"}


class DocumentProcessor(BaseProcessor):
    """Extracts text and metadata via Colab Unstructured hi_res (PDF/images) or fast local parsers."""

    def _extract_colab(self, file_path: str, mime_type: str, cfg: dict) -> ProcessingResult:
        url = f"{cfg['colab_url']}/parse"
        headers = build_colab_headers(cfg["colab_auth_token"])
        filename = os.path.basename(file_path)

        logger.info("Sending %s to Colab GPU parser: %s", filename, url)
        with open(file_path, "rb") as f:
            resp = httpx.post(
                url,
                files={"file": (filename, f, mime_type or "application/octet-stream")},
                data={"ocr_languages": settings.OCR_LANGUAGES},
                headers=headers,
                timeout=600.0,
            )
        resp.raise_for_status()
        data = resp.json()

        pages = data.get("pages", [])
        chunks = data.get("chunks") or _chunk_pages(pages)
        content = (data.get("content") or "\n\n".join(p.get("text", "") for p in pages)).strip()
        metadata = data.get("metadata") or {}
        metadata.setdefault("language", settings.OCR_LANGUAGES.split(",")[0])
        metadata["compute_backend"] = "colab_gpu"
        if data.get("gpu"):
            metadata["gpu"] = data["gpu"]

        logger.info("Colab parsed %d pages, %d chars from %s", len(pages), len(content), file_path)

        return ProcessingResult(
            content=content,
            pages=pages,
            chunks=chunks,
            metadata=metadata,
            tool_name=data.get("tool_name", "unstructured-hi_res-colab-gpu"),
            processing_action="OCR_COMPLETED",
        )

    def _extract_local(self, file_path: str, mime_type: str) -> ProcessingResult:
        ext = Path(file_path).suffix.lower()
        pages: list[dict] = []
        tool_name = "local-text"

        if ext == ".pdf" or mime_type == "application/pdf":
            # shortcut: local PDF fallback reads embedded text only; Colab /parse handles scanned PDFs via hi_res OCR
            from pypdf import PdfReader

            reader = PdfReader(file_path)
            for idx, page in enumerate(reader.pages, start=1):
                txt = (page.extract_text() or "").strip()
                if txt:
                    pages.append({"page_number": idx, "text": txt})
            tool_name = "pypdf-local-fallback"

        elif ext in (".png", ".jpg", ".jpeg", ".tiff", ".bmp", ".webp") or (mime_type or "").startswith("image/"):
            import pytesseract
            from PIL import Image

            lang = settings.OCR_LANGUAGES.replace(",", "+")
            with Image.open(file_path) as img:
                txt = pytesseract.image_to_string(img, lang=lang).strip()
            if txt:
                pages.append({"page_number": 1, "text": txt})
            tool_name = "pytesseract-local-fallback"

        elif ext == ".docx":
            from docx import Document

            doc = Document(file_path)
            txt = "\n".join(p.text.strip() for p in doc.paragraphs if p.text.strip())
            if txt:
                pages.append({"page_number": 1, "text": txt})
            tool_name = "python-docx-local-fallback"

        elif ext in (".xlsx", ".xlsm"):
            import openpyxl

            wb = openpyxl.load_workbook(file_path, data_only=True, read_only=True)
            try:
                for idx, sheet in enumerate(wb.worksheets, start=1):
                    rows = [
                        " | ".join(str(cell) for cell in row if cell is not None)
                        for row in sheet.iter_rows(values_only=True)
                    ]
                    txt = "\n".join(r for r in rows if r.strip())
                    if txt:
                        pages.append({"page_number": idx, "text": txt})
            finally:
                wb.close()
            tool_name = "openpyxl-local-fallback"

        else:
            txt = Path(file_path).read_text(encoding="utf-8", errors="replace").strip()
            if txt:
                pages.append({"page_number": 1, "text": txt})
            tool_name = "plain-text-local-fallback"

        content = "\n\n".join(p["text"] for p in pages)
        chunks = _chunk_pages(pages)
        metadata = {
            "author": None,
            "creation_date": None,
            "language": settings.OCR_LANGUAGES.split(",")[0],
            "compute_backend": "local_fallback",
        }

        logger.info("Local fallback parsed %d pages, %d chars from %s (%s)", len(pages), len(content), file_path, tool_name)

        return ProcessingResult(
            content=content,
            pages=pages,
            chunks=chunks,
            metadata=metadata,
            tool_name=tool_name,
            processing_action="OCR_COMPLETED",
        )

    def extract(self, file_path: str, mime_type: str) -> ProcessingResult:
        # Plain text & structured office formats parse in <50ms locally — no need for GPU layout OCR
        ext = Path(file_path).suffix.lower()
        if ext in _LOCAL_FAST_EXTS or (mime_type or "") in ("text/plain", "text/csv"):
            return self._extract_local(file_path, mime_type)

        cfg = get_compute_settings()
        if should_use_colab(cfg):
            try:
                return self._extract_colab(file_path, mime_type, cfg)
            except Exception as exc:
                if cfg["fallback_to_local"]:
                    logger.warning("Colab GPU document parse failed (%s) — falling back to local parser.", exc)
                    return self._extract_local(file_path, mime_type)
                raise
        elif cfg["compute_mode"] == "colab" and not cfg["colab_url"] and not cfg["fallback_to_local"]:
            raise RuntimeError("Compute mode is set to 'colab', but COLAB_URL is not configured.")

        return self._extract_local(file_path, mime_type)
