"""
Embedding Service
==================

Generates vector embeddings using Ollama's /api/embed endpoint (Colab GPU or local fallback).
Supports single-request batching via get_embeddings_batch() to cut HTTP roundtrips.
"""

import logging

import httpx

from app.core.compute_settings import get_compute_settings, resolve_ollama_target
from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()


def _request_embeddings(base_url: str, model: str, inputs: list[str], headers: dict[str, str]) -> list[list[float]]:
    resp = httpx.post(
        f"{base_url}/api/embed",
        json={"model": model, "input": inputs},
        headers=headers,
        timeout=300.0,
    )
    resp.raise_for_status()
    embeddings = resp.json().get("embeddings")
    if not embeddings or len(embeddings) != len(inputs):
        raise RuntimeError(f"Ollama returned unexpected embeddings count for model '{model}'")
    return embeddings


def get_embeddings_batch(texts: list[str]) -> list[list[float]]:
    """Generate vector embeddings for multiple texts in a single Ollama /api/embed request."""
    if not texts:
        return []

    truncated = [t[:8000] for t in texts]
    base_url, _llm_model, embed_model, headers, use_colab = resolve_ollama_target()

    try:
        vectors = _request_embeddings(base_url, embed_model, truncated, headers)
        logger.debug("Batch-embedded %d text(s) with %s via %s", len(vectors), embed_model, "colab" if use_colab else "local")
        return vectors
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        if use_colab and get_compute_settings().get("fallback_to_local", True):
            logger.warning("Colab Ollama batch embed failed (%s) — falling back to local Ollama.", exc)
            try:
                return _request_embeddings(
                    settings.OLLAMA_BASE_URL.rstrip("/"),
                    settings.OLLAMA_EMBEDDING_MODEL,
                    truncated,
                    {},
                )
            except (httpx.HTTPError, ValueError, RuntimeError) as fallback_exc:
                logger.error("Local Ollama batch embedding fallback failed: %s", fallback_exc)
                raise RuntimeError(f"Embedding generation failed: {fallback_exc}") from fallback_exc
        logger.error("Ollama batch embedding request failed: %s", exc)
        raise RuntimeError(f"Embedding generation failed: {exc}") from exc


def get_embedding(text: str) -> list[float]:
    """Generate a single vector embedding (used at query time)."""
    if not text or not text.strip():
        raise ValueError("Cannot embed empty text.")
    return get_embeddings_batch([text])[0]
