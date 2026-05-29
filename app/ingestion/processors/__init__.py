"""
Processor factory — routes file types to the correct processor.
"""

import logging

from app.ingestion.processors.base import BaseProcessor
from app.ingestion.processors.audio_video import AudioVideoProcessor
from app.ingestion.processors.document import DocumentProcessor

logger = logging.getLogger(__name__)

# Processor singletons (stateless, safe to reuse)
_document_processor = DocumentProcessor()
_av_processor = AudioVideoProcessor()

# file_type → processor mapping
_ROUTER: dict[str, BaseProcessor] = {
    "pdf": _document_processor,
    "photo": _document_processor,
    "document": _document_processor,
    "text": _document_processor,
    "spreadsheet": _document_processor,
    "email": _document_processor,
    "audio": _av_processor,
    "video": _av_processor,
}


def get_processor(file_type: str) -> BaseProcessor:
    """Return the appropriate processor for a given file type.

    Raises:
        ValueError: If no processor is registered for the file type.
    """
    processor = _ROUTER.get(file_type)
    if processor is None:
        raise ValueError(
            f"No processor registered for file_type={file_type!r}. "
            f"Supported types: {list(_ROUTER.keys())}"
        )
    logger.debug("Routing file_type=%s to %s", file_type, type(processor).__name__)
    return processor
