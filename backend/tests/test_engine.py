from fastapi.testclient import TestClient

from app.benchmark import run_benchmark_suite
from app.cases import build_consistent_control_case, build_harbor_street_case, build_meridian_gallery_case
from app.extractor import extract_witness_statement
from app.main import app
from app.models import ExtractStatementRequest
from app.solver import analyze_case

client = TestClient(app)


def test_54_case_benchmark():
    report = run_benchmark_suite()
    failed = [r for r in report.results if not r.passed]
    assert report.total_cases == 54
    assert report.passed_cases == 54, f"Failed benchmark cases: {failed}"
    assert report.control_false_positive_rate_pct == 0.0
    assert report.control_count >= 15
    assert report.extraction_passed == report.extraction_total == 5
    assert report.contradiction_recall_pct == 100.0


def test_harbor_street_flagship_proofs():
    case = build_harbor_street_case()
    report = analyze_case(case)
    assert report.global_status == "CONTRADICTION_UNSAT"
    assert len(report.kinematic_contradictions) == 1
    kp = report.kinematic_contradictions[0]
    assert kp.navigable_distance_m > kp.euclidean_distance_m
    assert kp.min_clock_drift_sec > 0.0
    assert len(kp.navigable_path) >= 3

    opt_by_id = {p.claim_id: p for p in report.optical_proofs}
    assert opt_by_id["C3"].status == "BLOCKED_STATIC"
    assert opt_by_id["C3"].occluder_id == "BLDG_WAREHOUSE"
    assert opt_by_id["C4"].status == "BLOCKED_DYNAMIC"
    assert opt_by_id["C4"].occluder_id == "DYN_TRUCK_01"
    assert opt_by_id["C5"].status == "CLEAR"
    assert set(report.maxsat.minimal_correction_set) == {"C2", "C3", "C4"}


def test_meridian_gallery_corridor_trap():
    case = build_meridian_gallery_case()
    report = analyze_case(case)
    assert report.global_status == "CONTRADICTION_UNSAT"
    kp = report.kinematic_contradictions[0]
    # Euclidean is ~18m, real corridor around the vault wall is >70m!
    assert kp.euclidean_distance_m < 22.0
    assert kp.navigable_distance_m > 65.0


def test_consistent_control_zero_false_positives():
    case = build_consistent_control_case()
    report = analyze_case(case)
    assert report.global_status == "CONSISTENT_SAT"
    assert len(report.kinematic_contradictions) == 0
    assert all(p.status == "CLEAR" for p in report.optical_proofs)
    assert report.optical_proofs[0].clearance_margin_m is not None
    assert report.optical_proofs[0].clearance_margin_m > 0.0


def test_offline_extractor_verbatim_provenance():
    case = build_harbor_street_case()
    stmt = "At 20:14:55 I stood at Harbor Pharmacy Entrance and saw the Silver Sedan in First Metro Bank North Alley."
    res = extract_witness_statement(
        ExtractStatementRequest(
            case=case,
            author_name="Judge Live Test",
            source_type="witness",
            statement_text=stmt,
            preferred_provider="offline",
        )
    )
    assert res.provider_used == "offline_deterministic"
    assert len(res.extracted_claims) == 1
    c = res.extracted_claims[0]
    assert c.claim_type == "observation"
    assert c.observer_landmark_id == "LM_PHARMACY_CORNER"
    assert c.landmark_id == "LM_BANK_ALLEY"
    assert c.quote_verified is True


def test_api_endpoints_end_to_end():
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    r_cases = client.get("/api/cases")
    assert r_cases.status_code == 200
    assert len(r_cases.json()) == 3
    r_bench = client.get("/api/benchmark")
    assert r_bench.status_code == 200
    assert r_bench.json()["passed_cases"] == 54


def test_concurrent_analysis_is_thread_safe():
    """Each of twelve concurrent suites owns independent solver contexts."""
    from concurrent.futures import ThreadPoolExecutor

    from app.benchmark import run_benchmark_suite

    with ThreadPoolExecutor(max_workers=12) as pool:
        reports = list(pool.map(lambda _: run_benchmark_suite(), range(12)))
    assert all(r.passed_cases == r.total_cases for r in reports)
