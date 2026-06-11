"""
Entity & Claim Extractor
=========================

Uses a locally-running Ollama LLM (default: mistral) to:
  1. Decompose a block of text into (subject, predicate, object) triples
  2. Classify entities by type (Person, Organization, Location, Asset)
  3. Infer temporal bounds (valid_from, valid_to) from the document content

All LLM calls are made via the Ollama REST API — no external service.
"""

import json
import logging
import re
from datetime import date
from typing import Any

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# TODO: Improve Prompts

_TRIPLE_PROMPT = """\
You are an investigative journalist's assistant. Given the following text excerpt,
extract all factual relationship triples in JSON format.

Rules:
- Each triple must have: subject, predicate, object, valid_from, valid_to
- valid_from and valid_to are YYYY-MM-DD date strings inferred from the text context.
  Use null if the date cannot be determined.
- valid_to is null if the relationship is ongoing or still valid.
- subject and object must be named entities (person, organisation, location, or asset).
- predicate should be a short verb phrase (e.g. OWNS, EMPLOYS, TRANSFERRED_TO, LOCATED_IN).
- entity_type must be one of: Person, Organization, Location, Asset.

Extract a MAXIMUM of {max_entities} factual relationship triples.

Return ONLY a valid JSON object with a single key "data" containing the array of triples. No explanation.

Example output:
{{
  "data": [
    {{
    "subject": "John Doe",
    "subject_type": "Person",
    "predicate": "OWNS",
    "object": "Shell Corp Ltd",
    "object_type": "Organization",
    "valid_from": "2015-03-01",
      "valid_to": "2020-06-30"
    }}
  ]
}}

Text:
\"\"\"
{text}
\"\"\"
"""


def _call_ollama(prompt: str) -> str:
    """Send a prompt to Ollama and return the raw response text."""
    payload = {
        "model": settings.OLLAMA_MODEL,
        "prompt": prompt,
        "format": "json",
        "stream": False,
        "options": {"temperature": 0.1},   # low temp for factual extraction
    }
    try:
        resp = httpx.post(
            f"{settings.OLLAMA_BASE_URL}/api/generate",
            json=payload,
            timeout=300.0,
        )
        resp.raise_for_status()
        return resp.json().get("response", "")
    except httpx.HTTPError as exc:
        logger.error("Ollama request failed: %s", exc)
        return ""


def _parse_date(value: str | None) -> date | None:
    """Parse an ISO date string, returning None on failure."""
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except (ValueError, TypeError):
        return None


def _extract_json_array(raw: str) -> list[dict]:
    """Extract the JSON array from a raw LLM response string."""
    try:
        # Since we added format: "json", the response should be exactly JSON.
        # But just in case there's whitespace or markdown wrappers, strip them.
        cleaned = raw.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        if cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        
        parsed = json.loads(cleaned.strip())
        
        # We asked for { "data": [...] }
        if isinstance(parsed, dict) and "data" in parsed:
            return parsed["data"]
        # Fallback if it ignored the "data" wrapper and just returned an array
        elif isinstance(parsed, list):
            return parsed
        return []
    except json.JSONDecodeError as exc:
        logger.warning("Failed to parse LLM JSON output: %s", exc)
        return []


def extract_triples(text: str) -> list[dict[str, Any]]:
    """Extract relationship triples from a text chunk using the local LLM.

    Returns a list of dicts with keys:
        subject, subject_type, predicate, object, object_type,
        valid_from (date | None), valid_to (date | None)
    """
    if not text or not text.strip():
        return []

    # Truncate to avoid exceeding context window
    truncated = text[:4000]
    prompt = _TRIPLE_PROMPT.format(text=truncated, max_entities=settings.MAX_EXTRACT_ENTITIES)
    raw = _call_ollama(prompt)
    raw_triples = _extract_json_array(raw)

    triples = []
    for t in raw_triples:
        try:
            triples.append({
                "subject": str(t["subject"]).strip(),
                "subject_type": str(t.get("subject_type", "Unknown")).strip(),
                "predicate": str(t["predicate"]).strip().upper(),
                "object": str(t["object"]).strip(),
                "object_type": str(t.get("object_type", "Unknown")).strip(),
                "valid_from": _parse_date(t.get("valid_from")),
                "valid_to": _parse_date(t.get("valid_to")),
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed triple: %s — %s", t, exc)

    logger.info("Extracted %d triples from text chunk (capped at %d).", len(triples[:settings.MAX_EXTRACT_ENTITIES]), settings.MAX_EXTRACT_ENTITIES)
    return triples[:settings.MAX_EXTRACT_ENTITIES]


# ── Claim extraction ──────────────────────────────────────────────────────────

_CLAIM_PROMPT = """\
You are an investigative journalist's assistant. Given the following text excerpt,
extract all verifiable factual claims.

Rules:
- Each claim must be a single, specific, verifiable statement of fact.
- For each claim, determine whether the text SUPPORTS or CONTRADICTS it.
- Include the key entities (people, organisations, locations) mentioned in the claim.
- Do NOT include opinions, speculation, or subjective statements.

Extract a MAXIMUM of {max_claims} verifiable factual claims.

Return ONLY a valid JSON object with a single key "data" containing the array of claims. No explanation.

Example output:
{{
  "data": [
    {{
    "claim_text": "John Doe owned Shell Corp Ltd from 2015 to 2020",
    "status": "SUPPORTS",
      "entities": ["John Doe", "Shell Corp Ltd"]
    }}
  ]
}}

Text:
\"\"\"
{text}
\"\"\"
"""


def extract_claims(text: str) -> list[dict[str, Any]]:
    """Extract verifiable claims from a text chunk using the local LLM.

    Returns a list of dicts with keys:
        claim_text (str), status ("SUPPORTS" | "CONTRADICTS"),
        entities (list[str])
    """
    if not text or not text.strip():
        return []

    truncated = text[:4000]
    prompt = _CLAIM_PROMPT.format(text=truncated, max_claims=settings.MAX_EXTRACT_CLAIMS)
    raw = _call_ollama(prompt)
    raw_claims = _extract_json_array(raw)

    claims = []
    for c in raw_claims:
        try:
            status = str(c.get("status", "SUPPORTS")).strip().upper()
            if status not in ("SUPPORTS", "CONTRADICTS"):
                status = "SUPPORTS"
            claims.append({
                "claim_text": str(c["claim_text"]).strip(),
                "status": status,
                "entities": [str(e).strip() for e in c.get("entities", [])],
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed claim: %s — %s", c, exc)

    logger.info("Extracted %d claims from text chunk (capped at %d).", len(claims[:settings.MAX_EXTRACT_CLAIMS]), settings.MAX_EXTRACT_CLAIMS)
    return claims[:settings.MAX_EXTRACT_CLAIMS]
