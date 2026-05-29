"""
Processing result and abstract base for all file processors.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field


@dataclass
class ProcessingResult:
    """Standardised output from any processor."""

    content: str
    """Full extracted / transcribed text."""

    pages: list[dict]
    """Page-level (or segment-level for audio) breakdown.
    Each entry: {"page_number": int, "text": str}"""

    chunks: list[dict]
    """Semantic chunks for LLM processing.
    Each entry: {"chunk_id": int, "text": str, "metadata": dict}"""

    metadata: dict
    """Extracted metadata: author, creation_date, language, etc."""

    tool_name: str
    """Identifier for the tool used, e.g. 'unstructured-v0.16+tesseract'."""

    processing_action: str
    """Action label for processing_history, e.g. 'OCR_COMPLETED'."""


class BaseProcessor(ABC):
    """Interface that every file-type processor must implement."""

    @abstractmethod
    def extract(self, file_path: str, mime_type: str) -> ProcessingResult:
        """Extract text and metadata from a file on disk.

        Args:
            file_path: Absolute path to the raw uploaded file.
            mime_type: Original MIME type from the upload.

        Returns:
            A ProcessingResult with extracted content.
        """
        ...
