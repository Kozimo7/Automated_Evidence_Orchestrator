"""
Probabilistic Trust Scorer
===========================

Implements the formula defined in architecture_design.md §Module 2 §5.

Per-evidence score:
    T(e) = S(e)^0.30 · R(e)^0.15 · C(e)^0.35 · K(e)^0.20

Claim-level confidence (complementary product):
    Confidence(claim) = 1 - ∏(1 - T(eᵢ))
"""

import math
from datetime import date, timedelta
from typing import Literal

# ── Weights ───────────────────────────────────────────────────────────────────
W_SOURCE = 0.30
W_RECENCY = 0.15
W_CORROBORATION = 0.35
W_CONSISTENCY = 0.20

# ── Decay constants ───────────────────────────────────────────────────────────
RECENCY_LAMBDA = 0.001          # half-life ≈ 693 days (~2 years)
CORROBORATION_ALPHA = 0.30      # saturation: 10 docs → C ≈ 0.95

# ── Source type base scores ───────────────────────────────────────────────────
SourceType = Literal[
    "official_record",
    "leaked_doc",
    "press_report",
    "press_release",
    "audio_transcript",
    "social_media",
]

SOURCE_SCORES: dict[str, float] = {
    "official_record": 0.95,
    "leaked_doc": 0.80,
    "press_report": 0.70,
    "press_release": 0.45,
    "audio_transcript": 0.35,
    "social_media": 0.20,
}
_DEFAULT_SOURCE_SCORE = 0.40    # for unknown / unmapped source types

# ── Consistency penalty ───────────────────────────────────────────────────────
CONSISTENCY_CONFLICT_SCORE = 0.20   # applied when doc contradicts a high-trust source
HIGH_TRUST_THRESHOLD = 0.75         # trust level above which a source is "high-trust"


# ── Sub-score calculators ─────────────────────────────────────────────────────

def score_source(source_type: str) -> float:
    """S(e) — base credibility from document source type."""
    return SOURCE_SCORES.get(source_type, _DEFAULT_SOURCE_SCORE)


def score_recency(
    document_date: date,
    investigation_date: date | None = None,
) -> float:
    """R(e) — recency decay relative to the investigation window.

    Uses today if no investigation_date is provided (default behaviour).
    A 2019 document is NOT penalised when investigating a 2019 event.
    """
    anchor = investigation_date or date.today()
    age_days = abs((anchor - document_date).days)
    return math.exp(-RECENCY_LAMBDA * age_days)


def score_corroboration(corroboration_count: int) -> float:
    """C(e) — how many other documents reference the same claim.

    0 docs  → C = 0.00
    3 docs  → C ≈ 0.59
    10 docs → C ≈ 0.95
    """
    return 1.0 - math.exp(-CORROBORATION_ALPHA * corroboration_count)


def score_consistency(has_conflict: bool) -> float:
    """K(e) — 1.0 unless the document contradicts a high-trust source."""
    return CONSISTENCY_CONFLICT_SCORE if has_conflict else 1.0


# ── Main trust score ──────────────────────────────────────────────────────────

def compute_trust_score(
    source_type: str,
    document_date: date,
    corroboration_count: int,
    has_conflict: bool,
    investigation_date: date | None = None,
) -> float:
    """Compute T(e) ∈ [0, 1] for a single piece of evidence.

    Uses a weighted geometric mean so that a single zero sub-score
    collapses the overall trust score.

    Args:
        source_type: Category of the source document.
        document_date: Publication or creation date of the document.
        corroboration_count: Number of other docs referencing the same claim.
        has_conflict: True if this document contradicts a high-trust source.
        investigation_date: The date the journalist is investigating.
            Defaults to today.

    Returns:
        Float in [0, 1].
    """
    s = score_source(source_type)
    r = score_recency(document_date, investigation_date)
    c = score_corroboration(corroboration_count)
    k = score_consistency(has_conflict)

    # Geometric mean with weights — protect against log(0)
    epsilon = 1e-9
    score = (
        (max(s, epsilon) ** W_SOURCE)
        * (max(r, epsilon) ** W_RECENCY)
        * (max(c, epsilon) ** W_CORROBORATION)
        * (max(k, epsilon) ** W_CONSISTENCY)
    )
    return round(min(max(score, 0.0), 1.0), 4)


# ── Claim-level aggregation ───────────────────────────────────────────────────

def compute_claim_confidence(trust_scores: list[float]) -> float:
    """Aggregate per-evidence trust scores into a claim-level confidence.

    Formula:  Confidence = 1 - ∏(1 - T(eᵢ))

    Grows with more evidence but never reaches 1.0 (epistemic humility).

    Args:
        trust_scores: List of T(e) values for all evidence supporting a claim.

    Returns:
        Float in [0, 1].
    """
    if not trust_scores:
        return 0.0
    product = 1.0
    for t in trust_scores:
        product *= 1.0 - t
    return round(1.0 - product, 4)
