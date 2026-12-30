"""
Dynamic compute settings stored in Redis so the user can toggle between
Colab (GPU, default) and Local (CPU/local Ollama) without restarting Docker.

Defaults come from app.core.config.Settings (.env / docker-compose.yml).
Values saved via the Admin UI are persisted in Redis and override env defaults.
"""

import json
import logging
from typing import Any

import redis

from app.core.config import get_settings

logger = logging.getLogger(__name__)

REDIS_KEY = "orchestrator:compute_settings"


def normalize_url(url: str) -> str:
    return (url or "").strip().rstrip("/")


def _default_settings() -> dict[str, Any]:
    env = get_settings()
    mode = (env.COMPUTE_MODE or "colab").strip().lower()
    if mode not in ("local", "colab"):
        mode = "colab"
    return {
        "compute_mode": mode,
        "colab_url": normalize_url(env.COLAB_URL),
        "colab_auth_token": (env.COLAB_AUTH_TOKEN or "").strip(),
        "colab_ollama_model": (env.COLAB_OLLAMA_MODEL or "gemma4:26b").strip(),
        "fallback_to_local": bool(env.COLAB_FALLBACK_TO_LOCAL),
    }


def _get_redis_client() -> redis.Redis:
    settings = get_settings()
    return redis.Redis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=3)


def get_compute_settings() -> dict[str, Any]:
    """Read dynamic compute settings from Redis, falling back to env defaults."""
    defaults = _default_settings()
    try:
        client = _get_redis_client()
        raw = client.get(REDIS_KEY)
        client.close()
        if raw:
            stored = json.loads(raw)
            if isinstance(stored, dict):
                for key in ("compute_mode", "colab_ollama_model", "fallback_to_local"):
                    if key in stored and stored[key] is not None:
                        defaults[key] = stored[key]
                if "colab_url" in stored and stored["colab_url"] is not None:
                    defaults["colab_url"] = normalize_url(str(stored["colab_url"]))
                if "colab_auth_token" in stored and stored["colab_auth_token"] is not None:
                    defaults["colab_auth_token"] = str(stored["colab_auth_token"]).strip()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to read compute settings from Redis, using env defaults: %s", exc)

    defaults["colab_url"] = normalize_url(defaults.get("colab_url", ""))
    defaults["compute_mode"] = "local" if defaults.get("compute_mode") == "local" else "colab"
    defaults["colab_ollama_model"] = (defaults.get("colab_ollama_model") or "gemma4:26b").strip()
    defaults["fallback_to_local"] = bool(defaults.get("fallback_to_local", True))
    defaults["colab_auth_token"] = (defaults.get("colab_auth_token") or "").strip()
    return defaults


def save_compute_settings(updates: dict[str, Any]) -> dict[str, Any]:
    """Persist compute settings to Redis and return the merged settings."""
    current = get_compute_settings()
    default_model = _default_settings()["colab_ollama_model"]

    if "compute_mode" in updates and updates["compute_mode"] in ("local", "colab"):
        current["compute_mode"] = updates["compute_mode"]
    if "colab_url" in updates and updates["colab_url"] is not None:
        current["colab_url"] = normalize_url(str(updates["colab_url"]))
    if "colab_ollama_model" in updates and updates["colab_ollama_model"] is not None:
        current["colab_ollama_model"] = str(updates["colab_ollama_model"]).strip() or default_model
    if "fallback_to_local" in updates and updates["fallback_to_local"] is not None:
        current["fallback_to_local"] = bool(updates["fallback_to_local"])

    if updates.get("clear_auth_token"):
        current["colab_auth_token"] = ""
    elif "colab_auth_token" in updates and updates["colab_auth_token"]:
        current["colab_auth_token"] = str(updates["colab_auth_token"]).strip()

    client = _get_redis_client()
    client.set(REDIS_KEY, json.dumps(current))
    client.close()
    return current


def mask_compute_settings(data: dict[str, Any]) -> dict[str, Any]:
    """Return a copy safe to expose to the frontend (hides raw token)."""
    token = data.get("colab_auth_token", "")
    return {
        "compute_mode": data.get("compute_mode", "colab"),
        "colab_url": data.get("colab_url", ""),
        "colab_ollama_model": data.get("colab_ollama_model", "gemma4:26b"),
        "fallback_to_local": bool(data.get("fallback_to_local", True)),
        "has_auth_token": bool(token),
    }


def build_colab_headers(token: str) -> dict[str, str]:
    """Return Authorization and ngrok headers for Colab tunnel requests."""
    headers: dict[str, str] = {"ngrok-skip-browser-warning": "true"}
    token = (token or "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def should_use_colab(cfg: dict[str, Any] | None = None) -> bool:
    """Return True when Colab mode is active AND a tunnel URL is configured."""
    data = cfg if cfg is not None else get_compute_settings()
    return data["compute_mode"] == "colab" and bool(data["colab_url"])


def resolve_ollama_target() -> tuple[str, str, str, dict[str, str], bool]:
    """Resolve active Ollama base URL, LLM model, embedding model, headers, and Colab flag.

    Returns:
        (base_url, llm_model, embedding_model, headers, use_colab)
    """
    env = get_settings()
    cfg = get_compute_settings()
    if should_use_colab(cfg):
        return (
            cfg["colab_url"],
            cfg["colab_ollama_model"] or env.OLLAMA_MODEL,
            env.OLLAMA_EMBEDDING_MODEL,  # keep embedding model consistent with Neo4j VECTOR_INDEX_DIMENSION
            build_colab_headers(cfg["colab_auth_token"]),
            True,
        )
    return (
        env.OLLAMA_BASE_URL.rstrip("/"),
        env.OLLAMA_MODEL,
        env.OLLAMA_EMBEDDING_MODEL,
        {},
        False,
    )
