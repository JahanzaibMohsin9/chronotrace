"""Statement-reading accuracy: labelled statements, scoring and the recorded result."""

from __future__ import annotations

import json
from pathlib import Path

from ..models import Claim, ExtractionEvaluation, ExtractionScore

HERE = Path(__file__).parent
STATEMENTS = HERE / "statements.json"
RESULTS = HERE / "results.json"

EXACT_FIELDS = (
    "claim_type",
    "actor_id",
    "observer_landmark_id",
    "landmark_id",
    "untested_reason",
)


def load_statements() -> list[dict]:
    return json.loads(STATEMENTS.read_text(encoding="utf-8"))


def matches(expected: dict, claim: Claim) -> bool:
    """Every field must agree, and the time must fall within the label's tolerance."""
    return (
        all(getattr(claim, f) == expected[f] for f in EXACT_FIELDS)
        and abs(claim.t_center_sec - expected["t"]) <= expected["tolerance"]
    )


def score(model: str, answers: list[tuple[dict, list[Claim]]]) -> tuple[ExtractionScore, list[str]]:
    """Score one model. A statement is correct only when nothing is missing or extra."""
    total = dict.fromkeys(
        [f for f in ExtractionScore.model_fields if f not in ("model", "statements")], 0
    )
    missed = []
    for row, claims in answers:
        left = list(claims)
        hits = 0
        for expected in row["expected"]:
            total["claims_expected"] += 1
            total["untested_expected"] += bool(expected["untested_reason"])
            found = next((c for c in left if matches(expected, c)), None)
            if found is not None:
                left.remove(found)
                hits += 1
                total["untested_correct"] += bool(expected["untested_reason"])
        total["claims_found"] += len(claims)
        total["claims_correct"] += hits
        total["quotes_verified"] += sum(c.quote_verified for c in claims)
        # The harmful mistake: testing words that make no testable claim.
        allowed = sum(not e["untested_reason"] for e in row["expected"])
        total["wrongly_tested"] += max(0, sum(not c.untested_reason for c in claims) - allowed)
        if hits == len(row["expected"]) == len(claims):
            total["statements_correct"] += 1
        else:
            missed.append(row["id"])
    return ExtractionScore(model=model, statements=len(answers), **total), missed


def recorded() -> ExtractionEvaluation | None:
    """The last recorded run, or None when it is missing."""
    try:
        return ExtractionEvaluation.model_validate_json(RESULTS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
