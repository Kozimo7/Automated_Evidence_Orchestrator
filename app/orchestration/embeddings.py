"""
Embedding Service
==================

Generates vector embeddings for text using the local Ollama /api/embed endpoint.

Used during ingestion to store chunk embeddings in Neo4j and at query time to
embed the journalist's natural-language query for vector similarity search.

The embedding model (default: nomic-embed-text) runs entirely locally via
Ollama — no external API calls.
"""

import logging

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


def get_embedding(text: str) -> list[float]:
    """Generate a vector embedding for the given text.

    Args:
        text: The text to embed.  Truncated internally to 8 000 chars
              to stay within model context limits.

    Returns:
        List of floats representing the embedding vector.

    Raises:
        RuntimeError: If the Ollama request fails or returns no embedding.
    """
    if not text or not text.strip():
        raise ValueError("Cannot embed empty text.")

    truncated = text[:8000]

    payload = {
        "model": settings.OLLAMA_EMBEDDING_MODEL,
        "input": truncated,
    }

    try:
        resp = httpx.post(
            f"{settings.OLLAMA_BASE_URL}/api/embed",
            json=payload,
            timeout=300.0,
        )
        resp.raise_for_status()
        data = resp.json()

        # Ollama /api/embed returns {"embeddings": [[...], ...]}
        embeddings = data.get("embeddings")
        if not embeddings or not embeddings[0]:
            raise RuntimeError(
                f"Ollama returned empty embeddings for model "
                f"'{settings.OLLAMA_EMBEDDING_MODEL}'"
            )

        vector = embeddings[0]
        logger.debug(
            "Generated embedding (dim=%d) with model %s",
            len(vector),
            settings.OLLAMA_EMBEDDING_MODEL,
        )
        return vector

    except httpx.HTTPError as exc:
        logger.error("Ollama embedding request failed: %s", exc)
        raise RuntimeError(f"Embedding generation failed: {exc}") from exc
