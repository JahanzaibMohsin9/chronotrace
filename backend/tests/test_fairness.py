"""A witness is flagged only when their own words cannot be true."""

import json

import pytest
from fastapi.testclient import TestClient

from app import counsel, guard
from app.cases import build_harbor_street_case
from app.extractor import (
    _convert_llm_payload_to_claims,
    _deterministic_offline_extract,
    _verify_quote_span,
)
from app.main import app
from app.models import Claim, ExtractStatementRequest
from app.solver import analyze_case

SAW = "At 20:14:55 I was at Harbor Pharmacy Entrance and saw the Silver Sedan in First Metro Bank North Alley."


@pytest.fixture(autouse=True)
def fresh_limits():
    guard.reset()
    yield
    guard.reset()


def request(text, **kwargs):
    return ExtractStatementRequest(case=build_harbor_street_case(), statement_text=text, **kwargs)


def ai_claims(text, transcribed=None, image=None, **fields):
    """Claims built from a model reply, without calling a model."""
    raw = {
        "claim_type": "observation",
        "actor_id": "ACT_SEDAN",
        "observer_landmark_id": "LM_PHARMACY_CORNER",
        "landmark_id": "LM_BANK_ALLEY",
        "t_center_sec": 295,
        "uncertainty_sec": 10,
        "transport_mode": "walk",
        "polarity": "affirmed",
        "place_relation": "at",
        "time_stated": True,
        "firsthand": True,
        "verbatim_quote": text,
        "ambiguity_notes": [],
        "confidence": 0.9,
    } | fields
    req = request(text, image_base64=image)
    payload = {"transcribed_text": transcribed or text, "claims": [raw], "global_ambiguity_notes": []}
    raw_text, claims, _ = _convert_llm_payload_to_claims(payload, req.case, req, "DOC")
    return raw_text, claims[0]


def verdict(claim):
    case = build_harbor_street_case()
    case.claims = [c for c in case.claims if c.id in ("C1", "C5", "C6")] + [claim]
    return analyze_case(case)


def test_the_same_sighting_is_flagged_only_when_affirmed():
    _, claim = ai_claims(SAW)
    assert claim.untested_reason == ""
    assert verdict(claim).maxsat.minimal_correction_set == [claim.id]


@pytest.mark.parametrize(
    ("fields", "reason"),
    [
        ({"polarity": "negated"}, "negated"),
        ({"place_relation": "toward"}, "direction"),
        ({"firsthand": False}, "hearsay"),
        ({"time_stated": False}, "no_time"),
        ({"t_center_sec": 480, "uncertainty_sec": 90}, "outside_case"),
        ({"verbatim_quote": "I saw the driver throw a gun away."}, "quote_missing"),
    ],
)
def test_words_that_cannot_support_a_test_never_flag_the_witness(fields, reason):
    _, claim = ai_claims(SAW, **fields)
    assert claim.untested_reason == reason
    assert claim.ambiguity_notes[0].startswith("Recorded, not tested.")
    report = verdict(claim)
    assert report.global_status == "CONSISTENT_SAT"
    assert claim.id not in {p.claim_id for p in report.optical_proofs}
    assert any(a.claim_id == claim.id for a in report.ambiguity_alerts)


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        (SAW, ""),
        (SAW.replace("saw", "did not see"), "negated"),
        (SAW.replace("saw", "didn\u2019t see"), "negated"),
        ("At 20:14:15 Marcus walked past the Corner Cafe towards Civic Parking Garage East Gate.", "direction"),
        ("Omar told me Marcus was at Corner Cafe Patio at 20:14:15.", "hearsay"),
        ("Marcus was at Corner Cafe Patio at 22:30:00.", "outside_case"),
        ("Marcus was at Corner Cafe Patio.", "no_time"),
        ("Marcus was at Corner Cafe Patio around quarter past eight.", "no_time"),
    ],
)
def test_offline_parser_makes_the_same_distinctions(text, reason):
    req = request(text, preferred_provider="offline")
    claims, _ = _deterministic_offline_extract(req.case, req, "DOC")
    assert claims and {c.untested_reason for c in claims} == {reason}


def test_an_unnamed_speaker_is_never_recorded_as_the_suspect():
    req = request("I was at Harbor Pharmacy Entrance at 20:14:55.", preferred_provider="offline")
    claims, notes = _deterministic_offline_extract(req.case, req, "DOC")
    assert claims == [] and notes
    # A suspect giving their own account is the exception.
    req = req.model_copy(update={"source_type": "suspect"})
    claims, _ = _deterministic_offline_extract(req.case, req, "DOC")
    assert [c.actor_id for c in claims] == ["ACT_MARCUS"]


@pytest.mark.parametrize(
    ("text", "author", "reason"),
    [
        ("A man in a red hoodie was at the crosswalk at 20:14:15.", "Reviewer", "not_named"),
        ("Someone was at the crosswalk that night at 20:14:15.", "Reviewer", "not_named"),
        ("Marcus was at the crosswalk at 20:14:15.", "Reviewer", ""),
        ("I was at the crosswalk at 20:14:15.", "Marcus Vance", ""),
    ],
)
def test_a_stranger_is_never_tested_as_a_named_person(text, author, reason):
    payload = {
        "claims": [
            {
                "claim_type": "presence",
                "actor_id": "ACT_MARCUS",
                "landmark_id": "LM_HARBOR_CROSSWALK",
                "t_center_sec": 255,
                "uncertainty_sec": 5,
                "verbatim_quote": text,
            }
        ]
    }
    req = request(text).model_copy(update={"author_name": author})
    _, [claim], _ = _convert_llm_payload_to_claims(payload, req.case, req, "DOC")
    assert claim.untested_reason == reason


def test_an_invented_quote_is_not_verified_by_the_models_own_transcription():
    invented = "I saw the Silver Sedan hit the cyclist."
    raw_text, claim = ai_claims("I was at the cafe.", transcribed=invented, verbatim_quote=invented)
    assert raw_text == "I was at the cafe."
    assert not claim.quote_verified and claim.untested_reason == "quote_missing"


def test_a_quote_read_from_a_photo_is_labelled_as_the_models_reading():
    raw_text, claim = ai_claims("", transcribed=SAW, image="abc", verbatim_quote=SAW)
    assert raw_text == SAW
    assert claim.quote_verified and claim.quote_source == "transcription"
    raw_text, claim = ai_claims("Note attached.", transcribed=SAW, image="abc", verbatim_quote=SAW)
    assert raw_text.startswith("Note attached.") and claim.quote_source == "transcription"
    start, end = claim.quote_span
    assert raw_text[start:end] == SAW


def test_quote_matching_forgives_typography_but_not_words():
    text = "I didn\u2019t see\n the car."
    assert _verify_quote_span(text, "I didn't see the car.") == (True, (0, len(text)))
    assert _verify_quote_span(text, "I did see the car.") == (False, None)


@pytest.mark.parametrize(("tolerance", "flagged"), [(1, True), (1.7, True), (1.8, False), (5, False)])
def test_a_passing_truck_counts_only_if_it_blocks_the_whole_window(tolerance, flagged):
    """Priya's view reopens 1.8 s after the time she gives."""
    case = build_harbor_street_case()
    case.claims = [c for c in case.claims if c.id == "C4"]
    case.claims[0].uncertainty_sec = tolerance
    report = analyze_case(case)
    assert report.optical_proofs[0].status == "BLOCKED_DYNAMIC"
    assert bool(report.maxsat.minimal_correction_set) is flagged


def test_review_mode_returns_claims_without_solving():
    body = request(SAW, preferred_provider="offline", review=True).model_dump(mode="json")
    with TestClient(app) as client:
        events = [json.loads(line) for line in client.post("/api/intake", json=body).iter_lines()]
    assert [e["stage"] for e in events] == [1, 2, 3]
    assert events[-1]["result"]["extracted_claims"] and "report" not in events[-1]


FACTS = ["63.66 m from the reported position. The path meets Brick Warehouse #7 at 33.276 m."]


@pytest.mark.parametrize(
    ("question", "problem"),
    [
        ("Where exactly were you standing relative to Brick Warehouse #7?", ""),
        ("How could you see past a wall 33.276 m away?", ""),
        ("How could you see past a wall 40 m away?", "number not in evidence"),
        ("What did Marcus tell you about the warehouse?", "name not in evidence"),
        ("Why are you lying about what you saw that night?", "loaded wording"),
        ("You could not have seen it from there.", "not a question"),
        ("How does the modeled route explain your timing?", "not a question a witness could answer"),
    ],
)
def test_ai_questions_must_stay_inside_the_evidence(question, problem):
    assert counsel.question_problem(question, FACTS, "I looked northeast.") == problem


def test_ai_questions_fall_back_when_they_fail_the_check(monkeypatch):
    report = analyze_case(build_harbor_street_case())
    base = next(b for b in report.briefs if b.id == "C3")
    replies = {}

    class FakeClient:
        def __init__(self, **_):
            self.chat = self.completions = self

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def create(self, **_):
            message = type("M", (), {"content": json.dumps(replies["now"])})
            return type("R", (), {"choices": [type("C", (), {"message": message})]})

    monkeypatch.setattr(counsel, "OpenAI", FakeClient)
    monkeypatch.setenv("OPENAI_API_KEY", "test")
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    good = {"question": "Where were you standing when you looked toward the alley?", "fact_id": "F1"}
    replies["now"] = {"questions": [good, {"question": "Why did you lie about it?", "fact_id": "F1"}]}
    assert counsel.enhance(report, base) == base
    replies["now"] = {"questions": [good, good | {"question": "What was between you and the car?"}]}
    written = counsel.enhance(report, base)
    assert written.provider != "deterministic" and written.basis == [base.fact, base.fact]


def test_claims_from_older_exports_are_still_tested():
    fields = build_harbor_street_case().claims[2].model_dump(exclude={"untested_reason", "quote_source"})
    assert Claim(**fields).untested_reason == ""
