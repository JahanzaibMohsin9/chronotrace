"""Measure how well each reader turns labelled statements into claims.

Run from backend/. The AI readers call paid APIs using the keys in .env.
    .venv/Scripts/python -m scripts.evaluate_extraction offline openai deepseek
"""

from __future__ import annotations

import datetime
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from dotenv import load_dotenv

from app.cases import get_all_cases
from app.evaluation import RESULTS, load_statements, recorded, score
from app.extractor import extract_witness_statement
from app.models import ExtractStatementRequest

NOTE = (
    "Statements and labels were written for this project, so this measures "
    "handling of known difficulties and not performance on real testimony. The first "
    "run led to one rule, applied to every AI reader: a person the statement never names "
    "is recorded but not tested."
)


def read(row: dict, provider: str, cases: dict):
    """A provider error falls back to the offline parser, so retry until the provider answers."""
    expected = "offline_deterministic" if provider == "offline" else provider
    for attempt in range(15):
        res = extract_witness_statement(
            ExtractStatementRequest(
                case=cases[row["case_id"]],
                author_name="Reviewer",
                statement_text=row["text"],
                preferred_provider=provider,
            )
        )
        if res.provider_used == expected:
            return res
        time.sleep(min(5, 1 + attempt))
    raise RuntimeError(f"{provider} did not answer {row['id']}: {res.ambiguity_notes[:1]}")


def main() -> None:
    load_dotenv()
    cases = {c.id: c for c in get_all_cases()}
    rows = load_statements()
    previous = recorded()
    scores = {s.model: s for s in (previous.scores if previous else [])}
    for provider in sys.argv[1:] or ["offline"]:
        with ThreadPoolExecutor(8) as pool:
            replies = list(pool.map(lambda r: read(r, provider, cases), rows))
        model = replies[0].model_used
        scores[model], missed = score(model, [(r, a.extracted_claims) for r, a in zip(rows, replies)])
        cost = sum(a.estimated_cost_usd for a in replies)
        print(f"\n{scores[model]}\nmissed {missed} · est. ${cost:.4f}", flush=True)
        for row, reply in zip(rows, replies):
            if row["id"] in missed:
                print(f"  {row['id']} [{row['category']}] {row['text']}")
                for c in reply.extracted_claims:
                    print(
                        f"      got {c.claim_type} {c.actor_id} {c.observer_landmark_id} -> "
                        f"{c.landmark_id} t={c.t_center_sec:g} {c.untested_reason or 'tested'}"
                    )
    RESULTS.write_text(
        json.dumps(
            {
                "recorded_on": datetime.date.today().isoformat(),
                "note": NOTE,
                "scores": [s.model_dump() for s in scores.values()],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
        newline="\n",
    )


if __name__ == "__main__":
    main()
