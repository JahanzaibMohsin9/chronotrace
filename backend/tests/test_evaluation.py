"""The statement-reading evaluation: labels are valid and scoring cannot flatter."""

from app.cases import get_all_cases
from app.evaluation import load_statements, matches, recorded, score
from app.models import Claim

CASES = {c.id: c for c in get_all_cases()}
ROWS = load_statements()


def perfect(expected):
    return Claim(
        id="X",
        source_id="D",
        source_name="Reviewer",
        t_center_sec=expected["t"],
        quote_verified=True,
        **{k: v for k, v in expected.items() if k not in ("t", "tolerance")},
    )


def test_every_label_refers_to_its_own_scene():
    assert len({r["id"] for r in ROWS}) == len(ROWS) >= 40
    for row in ROWS:
        case = CASES[row["case_id"]]
        people = {a.id for a in case.actors}
        places = {p.id for p in case.landmarks}
        for e in row["expected"]:
            assert e["actor_id"] in people and e["landmark_id"] in places
            assert (e["observer_landmark_id"] in places) == (e["claim_type"] == "observation")
            inside = 0 <= e["t"] <= case.duration_sec
            assert inside == (e["untested_reason"] != "outside_case")


def test_scoring_rewards_only_complete_answers():
    answers = [(r, [perfect(e) for e in r["expected"]]) for r in ROWS]
    full, missed = score("perfect", answers)
    assert full.statements_correct == len(ROWS) and not missed and full.wrongly_tested == 0
    empty, _ = score("silent", [(r, []) for r in ROWS])
    assert empty.claims_correct == 0
    assert empty.statements_correct == sum(not r["expected"] for r in ROWS)


def test_testing_a_denial_counts_as_the_harmful_mistake():
    row = next(r for r in ROWS if r["category"] == "negation")
    wrong = perfect(row["expected"][0]).model_copy(update={"untested_reason": ""})
    assert not matches(row["expected"][0], wrong)
    result, missed = score("careless", [(row, [wrong])])
    assert result.wrongly_tested == 1 and missed == [row["id"]]


def test_the_recorded_result_matches_the_current_statements():
    result = recorded()
    assert result is not None and result.scores
    assert all(s.statements == len(ROWS) for s in result.scores)
