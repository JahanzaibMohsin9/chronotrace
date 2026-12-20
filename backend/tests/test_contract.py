"""Solver invariants, API contract and extractor helpers across every built-in scene."""

import pytest
from fastapi.testclient import TestClient

from app import guard
from app.cases import get_all_cases
from app.counsel import briefs
from app.extractor import _parse_clock_to_epoch_offset, _verify_quote_span
from app.main import app
from app.scenes import PRESETS, preset
from app.solver import analyze_case

client = TestClient(app)
SCENES = [*get_all_cases(), *(preset(key) for key in sorted(PRESETS))]
IDS = [c.id for c in SCENES]


@pytest.fixture(autouse=True)
def fresh_limits():
    guard.reset()
    yield
    guard.reset()


def _signature(report):
    return (
        report.global_status,
        sorted(report.maxsat.minimal_correction_set),
        [(p.claim_id, p.status, p.hit_distance_m) for p in report.optical_proofs],
        [(k.claim_ids, k.min_required_time_sec) for k in report.kinematic_contradictions],
    )


@pytest.mark.parametrize("case", SCENES, ids=IDS)
def test_report_is_internally_consistent(case):
    report = analyze_case(case)
    enabled = {c.id for c in case.claims if c.enabled}
    mcs = set(report.maxsat.minimal_correction_set)
    assert mcs <= enabled
    assert report.total_claims_evaluated == len(enabled)
    # A verdict of UNSAT always names claims to review, and SAT names none.
    assert (report.global_status == "CONTRADICTION_UNSAT") == bool(mcs)
    for proof in report.optical_proofs:
        assert proof.claim_id in enabled
        if proof.status != "CLEAR":
            assert proof.hit_distance_m is not None
            assert 0 < proof.hit_distance_m <= proof.ray_length_m + 1e-6


@pytest.mark.parametrize("case", SCENES, ids=IDS)
def test_analysis_is_deterministic(case):
    assert _signature(analyze_case(case)) == _signature(analyze_case(case))


@pytest.mark.parametrize("case", SCENES, ids=IDS)
def test_removing_the_correction_set_restores_consistency(case):
    """MaxSAT's correction set is sufficient: without it the remaining claims are SAT."""
    report = analyze_case(case)
    if report.global_status == "CONSISTENT_SAT":
        pytest.skip("already consistent")
    corrected = case.model_copy(deep=True)
    for claim in corrected.claims:
        if claim.id in report.maxsat.minimal_correction_set:
            claim.enabled = False
    assert analyze_case(corrected).global_status == "CONSISTENT_SAT"


@pytest.mark.parametrize("case", SCENES, ids=IDS)
def test_wider_time_windows_never_add_travel_conflicts(case):
    """Uncertainty only relaxes travel constraints, so conflicts can only disappear."""
    before = {tuple(sorted(k.claim_ids)) for k in analyze_case(case).kinematic_contradictions}
    relaxed = case.model_copy(deep=True)
    for claim in relaxed.claims:
        claim.uncertainty_sec += 20
    after = {tuple(sorted(k.claim_ids)) for k in analyze_case(relaxed).kinematic_contradictions}
    assert after <= before


def test_briefs_cover_only_flagged_proofs_and_cite_measurements():
    report = analyze_case(SCENES[0])
    # Sightline briefs are keyed by claim, travel briefs by contradiction.
    flagged = {p.claim_id for p in report.optical_proofs if p.status != "CLEAR"} | {
        k.contradiction_id for k in report.kinematic_contradictions
    }
    found = briefs(report)
    assert found
    for brief in found:
        assert brief.id in flagged
        assert brief.provider == "deterministic"
        assert any(ch.isdigit() for ch in brief.fact)
        assert all(q.strip().endswith("?") for q in brief.questions)


def test_unknown_case_and_scene_return_404():
    assert client.get("/api/cases/no-such-case").status_code == 404
    assert client.get("/api/scenes/preset/atlantis").status_code == 404


@pytest.mark.parametrize("key", sorted(PRESETS))
def test_every_preset_scene_loads_offline(key):
    res = client.get(f"/api/scenes/preset/{key}")
    assert res.status_code == 200
    body = res.json()
    assert body["obstacles"] and body["attribution"]


def test_live_raycast_returns_one_proof_per_enabled_observation():
    case = SCENES[0]
    res = client.post(
        "/api/raycast-live",
        json={"case": case.model_dump(mode="json"), "t_eval_sec": case.initial_time},
    )
    assert res.status_code == 200
    observed = {c.id for c in case.claims if c.enabled and c.claim_type == "observation"}
    returned = {p["claim_id"] for p in res.json()}
    assert returned and returned <= observed
    assert all(p["t_eval_sec"] == case.initial_time for p in res.json())


@pytest.mark.parametrize(
    ("clock", "epoch", "expected"),
    [
        ("20:14:15", "20:10:00", 255.0),
        ("20:10", "20:10:00", 0.0),
        ("8:14 pm", "20:10:00", 240.0),
        ("8:14", "20:10:00", 240.0),  # 12-hour shorthand in an evening case
        ("not a time", "20:10:00", None),
    ],
)
def test_clock_parsing(clock, epoch, expected):
    assert _parse_clock_to_epoch_offset(clock, epoch) == expected


def test_quote_spans_are_verbatim_or_rejected():
    text = "At 20:14:55 I was at Harbor Pharmacy Entrance."
    assert _verify_quote_span(text, "Harbor Pharmacy") == (True, (21, 36))
    assert _verify_quote_span(text, "harbor pharmacy")[0]
    assert _verify_quote_span(text, "First Metro Bank") == (False, None)
    assert _verify_quote_span("", "x") == (False, None)
