"""
Entity & Claim Extractor
=========================

Uses a locally-running Ollama LLM (or Colab GPU Ollama) to:
  1. Decompose a block of text into (subject, predicate, object) triples
  2. Classify entities by type (Person, Organization, Location, Asset)
  3. Infer temporal bounds (valid_from, valid_to) from the document content
  4. Extract verifiable factual claims alongside a verbatim source quote

All LLM calls are made via the Ollama REST API — no external SaaS service.
"""

import json
import logging
from datetime import date
from typing import Any

import httpx

from app.core.compute_settings import get_compute_settings, resolve_ollama_target
from app.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# Placeholder/junk entity strings that small LLMs occasionally emit
JUNK_ENTITY_NAMES: frozenset[str] = frozenset({
    "",
    "none",
    "null",
    "n/a",
    "na",
    "unknown",
    "unspecified",
    "document format",
    "document",
    "text",
    "file",
    "various",
    "other",
    "not specified",
    "not mentioned",
    "undefined",
})


def is_junk_entity(name: str | None) -> bool:
    """Return True when an extracted entity name is a placeholder or empty."""
    if not name:
        return True
    cleaned = name.strip().lower()
    if len(cleaned) < 2:
        return True
    if cleaned in JUNK_ENTITY_NAMES:
        return True
    return False


_TRIPLE_PROMPT = """\
You are an investigative journalist's assistant. Given the following text excerpt,
extract all factual relationship triples in JSON format.

Rules:
- Each triple must have: subject, subject_type, predicate, object, object_type, valid_from, valid_to
- valid_from and valid_to are YYYY-MM-DD date strings inferred from the text context.
  Use null if the date cannot be determined.
- valid_to is null if the relationship is ongoing or still valid.
- subject and object must be concrete named entities (person, organisation, location, or asset). Never output "None", "Unknown", or generic placeholders.
- predicate should be a short UPPERCASE verb phrase (e.g. OWNS, EMPLOYS, SUPPLIES, TRANSFERRED_TO, LOCATED_IN).
- subject_type and object_type must be one of: Person, Organization, Location, Asset.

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


def _post_ollama_generate(base_url: str, payload: dict[str, Any], headers: dict[str, str]) -> str:
    """POST to /api/generate, retrying without `think` if the model doesn't support thinking."""
    resp = httpx.post(
        f"{base_url}/api/generate",
        json=payload,
        headers=headers,
        timeout=300.0,
    )
    if resp.status_code == 400 and "think" in payload and "think" in resp.text.lower():
        retry_payload = {k: v for k, v in payload.items() if k != "think"}
        resp = httpx.post(
            f"{base_url}/api/generate",
            json=retry_payload,
            headers=headers,
            timeout=300.0,
        )
    resp.raise_for_status()
    return resp.json().get("response", "")


def _call_ollama(prompt: str) -> str:
    """Send a prompt to the active Ollama endpoint (local or Colab GPU)."""
    base_url, model, _embed_model, headers, use_colab = resolve_ollama_target()
    payload = {
        "model": model,
        "prompt": prompt,
        "format": "json",
        "stream": False,
        "think": False,
        "options": {"temperature": 0.1},
    }
    try:
        return _post_ollama_generate(base_url, payload, headers)
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        if use_colab and get_compute_settings().get("fallback_to_local", True):
            logger.warning("Colab Ollama generate failed (%s) — falling back to local Ollama.", exc)
            fallback_payload = {**payload, "model": settings.OLLAMA_MODEL}
            try:
                return _post_ollama_generate(
                    settings.OLLAMA_BASE_URL.rstrip("/"),
                    fallback_payload,
                    {},
                )
            except (httpx.HTTPError, ValueError, RuntimeError) as fallback_exc:
                logger.error("Local Ollama fallback request failed: %s", fallback_exc)
                return ""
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
        cleaned = raw.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        if cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]

        parsed = json.loads(cleaned.strip())

        if isinstance(parsed, dict) and "data" in parsed:
            return parsed["data"]
        elif isinstance(parsed, list):
            return parsed
        return []
    except json.JSONDecodeError as exc:
        logger.warning("Failed to parse LLM JSON output: %s", exc)
        return []


def extract_triples(text: str) -> list[dict[str, Any]]:
    """Extract relationship triples from a text chunk using the local LLM."""
    if not text or not text.strip():
        return []

    truncated = text[:4000]
    prompt = _TRIPLE_PROMPT.format(text=truncated, max_entities=settings.MAX_EXTRACT_ENTITIES)
    raw = _call_ollama(prompt)
    raw_triples = _extract_json_array(raw)

    triples = []
    for t in raw_triples:
        try:
            subj = str(t["subject"]).strip()
            obj = str(t["object"]).strip()
            pred = str(t["predicate"]).strip().upper()
            if is_junk_entity(subj) or is_junk_entity(obj) or not pred:
                continue
            triples.append({
                "subject": subj,
                "subject_type": str(t.get("subject_type", "Organization")).strip(),
                "predicate": pred,
                "object": obj,
                "object_type": str(t.get("object_type", "Organization")).strip(),
                "valid_from": _parse_date(t.get("valid_from")),
                "valid_to": _parse_date(t.get("valid_to")),
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed triple: %s — %s", t, exc)

    logger.info(
        "Extracted %d triples from text chunk (capped at %d).",
        len(triples[:settings.MAX_EXTRACT_ENTITIES]),
        settings.MAX_EXTRACT_ENTITIES,
    )
    return triples[:settings.MAX_EXTRACT_ENTITIES]


# ── Claim extraction ──────────────────────────────────────────────────────────

_CLAIM_PROMPT = """\
You are an investigative journalist's assistant. Given the following text excerpt,
extract all verifiable factual claims.

Rules:
- Each claim must be a single, specific, verifiable statement of fact.
- For each claim, determine whether the text SUPPORTS or CONTRADICTS it.
- Include "source_quote": the exact 1-2 sentence verbatim quote copied directly from the text that the claim is taken from.
- Include the key entities (people, organisations, locations) mentioned in the claim.
- Do NOT include opinions, speculation, or subjective statements.

Extract a MAXIMUM of {max_claims} verifiable factual claims.

Return ONLY a valid JSON object with a single key "data" containing the array of claims. No explanation.

Example output:
{{
  "data": [
    {{
      "claim_text": "John Doe owned Shell Corp Ltd from 2015 to 2020",
      "source_quote": "Registry filings confirm that John Doe held 100% of Shell Corp Ltd shares between 2015 and 2020.",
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
    """Extract verifiable claims and verbatim source quotes from a text chunk."""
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
            claim_text = str(c["claim_text"]).strip()
            if not claim_text:
                continue
            source_quote = str(c.get("source_quote") or "").strip()[:800]
            entities = [
                str(e).strip()
                for e in c.get("entities", [])
                if not is_junk_entity(str(e))
            ]
            claims.append({
                "claim_text": claim_text,
                "source_quote": source_quote,
                "status": status,
                "entities": entities,
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed claim: %s — %s", c, exc)

    logger.info(
        "Extracted %d claims from text chunk (capped at %d).",
        len(claims[:settings.MAX_EXTRACT_CLAIMS]),
        settings.MAX_EXTRACT_CLAIMS,
    )
    return claims[:settings.MAX_EXTRACT_CLAIMS]


# ── Combined extraction (1 LLM call per chunk — 2x faster) ────────────────────

_COMBINED_PROMPT = """\
You are an investigative journalist's assistant. Given the text excerpt below,
extract BOTH factual relationship triples AND verifiable factual claims in a single JSON object.

Rules for "triples" (MAXIMUM {max_entities}):
- Each item: subject, subject_type, predicate, object, object_type, valid_from, valid_to
- subject_type / object_type must be one of: Person, Organization, Location, Asset
- Never use placeholder names like "None", "Unknown", or "Document format".
- predicate: short UPPERCASE verb phrase (e.g. OWNS, EMPLOYS, SUPPLIES, TRANSFERRED_TO, LOCATED_IN)
- valid_from / valid_to: YYYY-MM-DD strings or null

Rules for "claims" (MAXIMUM {max_claims}):
- Each item: claim_text, source_quote, status ("SUPPORTS" or "CONTRADICTS"), entities (list of names)
- source_quote: exact 1-2 sentence verbatim quote copied directly from the text where the claim comes from.
- Only specific verifiable facts; no opinions or speculation.

Return ONLY valid JSON with keys "triples" and "claims". No explanation.

Example:
{{
  "triples": [
    {{
      "subject": "John Doe",
      "subject_type": "Person",
      "predicate": "OWNS",
      "object": "Shell Corp Ltd",
      "object_type": "Organization",
      "valid_from": "2015-03-01",
      "valid_to": null
    }}
  ],
  "claims": [
    {{
      "claim_text": "John Doe owned Shell Corp Ltd starting in 2015",
      "source_quote": "Corporate records show John Doe acquired Shell Corp Ltd on 1 March 2015.",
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


def _parse_combined_json(raw: str) -> tuple[list[dict], list[dict]]:
    cleaned = raw.strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[7:]
    if cleaned.startswith("```"):
        cleaned = cleaned[3:]
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]
    try:
        parsed = json.loads(cleaned.strip())
    except json.JSONDecodeError as exc:
        logger.warning("Failed to parse combined LLM JSON output: %s", exc)
        return [], []
    if not isinstance(parsed, dict):
        return [], []
    raw_triples = parsed.get("triples") if isinstance(parsed.get("triples"), list) else []
    raw_claims = parsed.get("claims") if isinstance(parsed.get("claims"), list) else []
    return raw_triples, raw_claims


def extract_triples_and_claims(text: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract relationship triples and verifiable claims (with verbatim quotes) in one LLM call."""
    if not text or not text.strip():
        return [], []

    truncated = text[:4000]
    prompt = _COMBINED_PROMPT.format(
        text=truncated,
        max_entities=settings.MAX_EXTRACT_ENTITIES,
        max_claims=settings.MAX_EXTRACT_CLAIMS,
    )
    raw = _call_ollama(prompt)
    raw_triples, raw_claims = _parse_combined_json(raw)

    triples = []
    for t in raw_triples:
        try:
            subj = str(t["subject"]).strip()
            obj = str(t["object"]).strip()
            pred = str(t["predicate"]).strip().upper()
            if is_junk_entity(subj) or is_junk_entity(obj) or not pred:
                continue
            triples.append({
                "subject": subj,
                "subject_type": str(t.get("subject_type", "Organization")).strip(),
                "predicate": pred,
                "object": obj,
                "object_type": str(t.get("object_type", "Organization")).strip(),
                "valid_from": _parse_date(t.get("valid_from")),
                "valid_to": _parse_date(t.get("valid_to")),
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed triple: %s — %s", t, exc)

    claims = []
    for c in raw_claims:
        try:
            status = str(c.get("status", "SUPPORTS")).strip().upper()
            if status not in ("SUPPORTS", "CONTRADICTS"):
                status = "SUPPORTS"
            claim_text = str(c["claim_text"]).strip()
            if not claim_text:
                continue
            source_quote = str(c.get("source_quote") or "").strip()[:800]
            entities = [
                str(e).strip()
                for e in c.get("entities", [])
                if not is_junk_entity(str(e))
            ]
            claims.append({
                "claim_text": claim_text,
                "source_quote": source_quote,
                "status": status,
                "entities": entities,
            })
        except (KeyError, TypeError) as exc:
            logger.debug("Skipping malformed claim: %s — %s", c, exc)

    triples = triples[:settings.MAX_EXTRACT_ENTITIES]
    claims = claims[:settings.MAX_EXTRACT_CLAIMS]
    logger.info("Extracted %d triples and %d claims in 1 call.", len(triples), len(claims))
    return triples, claims
