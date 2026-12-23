from __future__ import annotations

import copy
import time

from .cases import (
    build_consistent_control_case,
    build_harbor_street_case,
    build_meridian_gallery_case,
)
from .models import (
    BenchmarkCaseResult,
    BenchmarkSuiteReport,
    BoxSize,
    Claim,
    DynamicOccluder,
    ForensicCase,
    MotionKeyframe,
    Obstacle,
    Vec2,
    Vec3,
)
from .evaluation import recorded
from .solver import analyze_case
from .scenarios import additional_cases, extraction_score


def _make_benchmark_cases() -> list[tuple[str, str, str, str, str, ForensicCase]]:
    """
    Original cases plus imported scenes, sensors and multi-stop routes.
      - 8 Consistent Controls (must return CONSISTENT_SAT — 0% false positive rate!)
      - 6 Static 3D Optical Occlusion cases
      - 4 Dynamic Moving-Occluder Temporal cases
      - 5 Navigable-Path Kinematic Z3 UNSAT cases (including Euclidean-feasible / Corridor-UNSAT)
      - 2 Weighted MaxSAT Minimal Correction Set recovery cases
    Returns list of (id, name, category, expected_status, expected_type, ForensicCase).
    """
    cases: list[tuple[str, str, str, str, str, ForensicCase]] = []

    # --- A. 8 CONSISTENT CONTROL CASES (Expected: CONSISTENT_SAT) ---
    # 1. Baseline Greenway Control (1.05m hedge cleared by 1.65m eye)
    cases.append(("B01", "Greenway Control — Low 1.05m Hedge Cleared", "control", "CONSISTENT_SAT", "none", build_consistent_control_case()))

    # 2. Harbor Street — Elevated Balcony Witness Only (clears 3.6m Delivery Truck at T+255s)
    c2 = build_harbor_street_case()
    c2.claims = [c for c in c2.claims if c.id in ("C1", "C5")]
    cases.append(("B02", "2nd-Floor Balcony (5.65m) Clears 3.6m Delivery Truck", "control", "CONSISTENT_SAT", "none", c2))

    # 3. Harbor Street — Priya observes BEFORE truck arrives (T+235s, truck still east at x=50m)
    c3 = build_harbor_street_case()
    c3_priya = copy.deepcopy(next(c for c in c3.claims if c.id == "C4"))
    c3_priya.t_center_sec = 235.0
    c3.claims = [c3_priya]
    cases.append(("B03", "Dynamic Sightline Clear Before Delivery Truck Enters", "control", "CONSISTENT_SAT", "none", c3))

    # 4. Harbor Street — Priya observes AFTER truck exits (T+272s, truck already west at x=-55m)
    c4 = build_harbor_street_case()
    c4_priya = copy.deepcopy(next(c for c in c4.claims if c.id == "C4"))
    c4_priya.t_center_sec = 272.0
    c4.claims = [c4_priya]
    cases.append(("B04", "Dynamic Sightline Clear After Delivery Truck Exits", "control", "CONSISTENT_SAT", "none", c4))

    # 5. Harbor Street — Marcus given realistic 65s walking time to Civic Garage
    c5 = build_harbor_street_case()
    c5.claims = [copy.deepcopy(c) for c in c5.claims if c.id in ("C1", "C2")]
    c5.claims[1].t_center_sec = 65.0
    cases.append(("B05", "Feasible Outdoor Navigable Walk (65s for ~97m)", "control", "CONSISTENT_SAT", "none", c5))

    # 6. Harbor Street — Marcus driving a vehicle (18 m/s) in 25s
    c6 = build_harbor_street_case()
    c6.claims = [copy.deepcopy(c) for c in c6.claims if c.id in ("C1", "C2")]
    c6.claims[1].transport_mode = "vehicle"
    cases.append(("B06", "Feasible Urban Vehicle Transit (25s at 18 m/s)", "control", "CONSISTENT_SAT", "none", c6))

    # 7. Meridian Gallery — Curator given 55s to walk around 34m concrete divider
    c7 = build_meridian_gallery_case()
    c7.claims = [copy.deepcopy(c) for c in c7.claims if c.id in ("M1", "M2")]
    c7.claims[1].t_center_sec = 55.0
    cases.append(("B07", "Feasible Indoor Corridor Route Around Vault Divider (55s)", "control", "CONSISTENT_SAT", "none", c7))

    # 8. Fuzzy human time uncertainty (±60s) resolves tight boundary without false positive
    c8 = build_meridian_gallery_case()
    c8.claims = [copy.deepcopy(c) for c in c8.claims if c.id in ("M1", "M2")]
    c8.claims[1].uncertainty_sec = 45.0
    cases.append(("B08", "Wide Human Uncertainty (±45s) Prevents False Contradiction", "control", "CONSISTENT_SAT", "none", c8))

    # --- B. 6 STATIC 3D OPTICAL OCCLUSION CASES ---
    # 9. Harbor Street — David blocked by Brick Warehouse #7
    c9 = build_harbor_street_case()
    c9.claims = [next(c for c in c9.claims if c.id == "C3")]
    cases.append(("B09", "Static Building Occlusion — Brick Warehouse #7", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c9))

    # 10. Meridian Gallery — Guard blocked by 2.5m Marble Partition
    c10 = build_meridian_gallery_case()
    c10.claims = [next(c for c in c10.claims if c.id == "M3")]
    cases.append(("B10", "Indoor 2.5m Marble Display Partition Occlusion", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c10))

    # 11. Greenway Hedge raised from 1.05m -> 2.1m now blocks eye-level sightline
    c11 = build_consistent_control_case()
    c11.obstacles[0].size.height = 2.1
    cases.append(("B11", "Raised 2.1m Park Hedge Blocks 1.65m Eye-Level Ray", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c11))

    # 12. Harbor Retaining Wall blocks sightline between Cafe Patio and Bank Alley
    c12 = build_harbor_street_case()
    c12_obs = copy.deepcopy(next(c for c in c12.claims if c.id == "C3"))
    c12_obs.id = "C12_OBS"
    c12_obs.observer_landmark_id = "LM_CAFE_PATIO"
    c12_obs.landmark_id = "LM_BANK_ALLEY"
    c12.claims = [c12_obs]
    cases.append(("B12", "Retaining Wall + Warehouse Double Occlusion", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c12))

    # 13. Meridian Vault Concrete Divider blocks cross-room claim (Vault -> East Wing)
    c13 = build_meridian_gallery_case()
    c13_obs = copy.deepcopy(next(c for c in c13.claims if c.id == "M3"))
    c13_obs.id = "M13_OBS"
    c13_obs.observer_landmark_id = "LM_VAULT_DOOR"
    c13_obs.landmark_id = "LM_EAST_WING"
    c13.claims = [c13_obs]
    cases.append(("B13", "Reinforced Vault Concrete Wall Blocks Sightline", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c13))

    # 14. Observer Pin Override dragged behind Harbor Pharmacy building -> blocked!
    c14 = build_harbor_street_case()
    c14_obs = copy.deepcopy(next(c for c in c14.claims if c.id == "C5"))
    c14_obs.id = "C14_PIN"
    c14_obs.observer_pos_override = Vec3(x=-46.0, y=1.65, z=28.0)  # Behind Harbor Pharmacy!
    c14.claims = [c14_obs]
    cases.append(("B14", "Dragged Witness Pin Behind Building Blocks Sightline", "static_optical", "CONTRADICTION_UNSAT", "optical_static", c14))

    # --- C. 4 DYNAMIC MOVING-OCCLUDER TEMPORAL CASES ---
    # 15. Priya Nair blocked by 3.6m Delivery Truck at T+255s
    c15 = build_harbor_street_case()
    c15.claims = [next(c for c in c15.claims if c.id == "C4")]
    cases.append(("B15", "Moving 3.6m Delivery Truck Slices Sightline at T+255s", "dynamic_optical", "CONTRADICTION_UNSAT", "optical_dynamic", c15))

    # 16. Rotated OBB Bus (yaw=0.45 rad) blocking Greenway crosswalk sightline
    c16 = build_consistent_control_case()
    c16.dynamic_occluders.append(
        DynamicOccluder(
            id="DYN_BUS",
            name="City Transit Articulated Bus",
            kind="bus",
            size=BoxSize(width=12.0, height=3.4, depth=2.6),
            keyframes=[
                MotionKeyframe(t=0.0, x=0.0, z=0.0, yaw=0.45),
                MotionKeyframe(t=60.0, x=0.0, z=0.0, yaw=0.45),
            ],
        )
    )
    c16.claims = [copy.deepcopy(c16.claims[0])]
    c16.claims[0].uncertainty_sec = 5.0
    cases.append(("B16", "Rotated OBB Transit Bus Blocks Crosswalk Sightline", "dynamic_optical", "CONTRADICTION_UNSAT", "optical_dynamic", c16))

    # 17. Truck shifted slightly off-center (x=-21.0 at T+255s) still clips ray
    c17 = build_harbor_street_case()
    c17.claims = [copy.deepcopy(next(c for c in c17.claims if c.id == "C4"))]
    c17.claims[0].uncertainty_sec = 0.5  # The view opens 0.9 s later, so a wider window is consistent.
    c17.dynamic_occluders[0].keyframes[2].x = -20.5
    cases.append(("B17", "Edge-Clipping Delivery Truck Rear Bumper Occlusion", "dynamic_optical", "CONTRADICTION_UNSAT", "optical_dynamic", c17))

    # 18. Combined Static + Dynamic Occlusion in Full Harbor Street Case
    cases.append(("B18", "Full Harbor Street Multi-Modal Case (Static+Dynamic+Z3)", "dynamic_optical", "CONTRADICTION_UNSAT", "multi", build_harbor_street_case()))

    # --- D. 5 NAVIGABLE-PATH KINEMATIC Z3 UNSAT CASES ---
    # 19. Harbor Street Marcus Alibi UNSAT Core (Cafe -> Civic Garage in 25s on foot)
    c19 = build_harbor_street_case()
    c19.claims = [c for c in c19.claims if c.id in ("C1", "C2")]
    cases.append(("B19", "Outdoor Navigable-Path Walking Alibi UNSAT Core", "kinematic_z3", "CONTRADICTION_UNSAT", "kinematic", c19))

    # 20. Meridian Gallery Wall-Following Corridor Trap (18m Euclidean vs ~80m Corridor!)
    c20 = build_meridian_gallery_case()
    c20.claims = [c for c in c20.claims if c.id in ("M1", "M2")]
    cases.append(("B20", "Euclidean-Feasible / Corridor-UNSAT Museum Vault Trap", "kinematic_z3", "CONTRADICTION_UNSAT", "kinematic", c20))

    # 21. Simultaneous Presence Impossibility (Same actor at two landmarks at t=0 ±2s)
    c21 = build_consistent_control_case()
    c21_c2 = copy.deepcopy(c21.claims[1])
    c21_c2.t_center_sec = 0.0
    c21_c2.uncertainty_sec = 2.0
    c21.claims[0].uncertainty_sec = 2.0
    c21.claims = [c21.claims[0], c21_c2]
    cases.append(("B21", "Simultaneous Presence Impossibility (Two Places at T=0)", "kinematic_z3", "CONTRADICTION_UNSAT", "kinematic", c21))

    # 22. Sprint Speed Ceiling Violation (5.5 m/s still cannot clear 97m in 8s)
    c22 = build_harbor_street_case()
    c22.claims = [copy.deepcopy(c) for c in c22.claims if c.id in ("C1", "C2")]
    c22.claims[1].t_center_sec = 6.0
    c22.claims[1].uncertainty_sec = 2.0
    c22.claims[1].transport_mode = "run"
    cases.append(("B22", "Human Sprint Ceiling (5.5 m/s) Z3 Violation", "kinematic_z3", "CONTRADICTION_UNSAT", "kinematic", c22))

    # 23. Completely Walled-Off Room Impossibility (unreachable obstacle perimeter)
    c23 = build_meridian_gallery_case()
    c23.obstacles.append(
        Obstacle(
            id="WALL_SEAL",
            name="Sealed South Security Bulkhead",
            kind="wall",
            center=Vec2(x=0.0, z=17.5),
            size=BoxSize(width=1.4, height=4.2, depth=10.0),
            color="#475569",
        )
    )
    c23.claims = [copy.deepcopy(c) for c in c23.claims if c.id in ("M1", "M2")]
    c23.claims[1].t_center_sec = 100.0  # Even with 100s, sealed wall makes it unreachable!
    cases.append(("B23", "Sealed Bulkhead Unreachable Room Impossibility", "kinematic_z3", "CONTRADICTION_UNSAT", "kinematic", c23))

    # --- E. 2 WEIGHTED MAXSAT WITNESS CREDIBILITY RECOVERY CASES ---
    # 24. Harbor Street MaxSAT must preserve Hard Sensor C1 & Clear Witness C5, flag C2/C3/C4
    c24 = build_harbor_street_case()
    cases.append(("B24", "MaxSAT Preserves Hard POS Sensor + Balcony Witness", "maxsat_recovery", "CONTRADICTION_UNSAT", "maxsat", c24))

    # 25. Meridian Gallery MaxSAT must preserve Hard Keycard M1, flag Suspect M2 & Guard M3
    c25 = build_meridian_gallery_case()
    cases.append(("B25", "MaxSAT Preserves Hard Keycard Badge Log Over Alibi", "maxsat_recovery", "CONTRADICTION_UNSAT", "maxsat", c25))

    for i, scenario in enumerate(additional_cases(), 26):
        cases.append((f"B{i}", *scenario))
    return cases


def run_benchmark_suite() -> BenchmarkSuiteReport:
    t0 = time.perf_counter()
    suite = _make_benchmark_cases()
    results: list[BenchmarkCaseResult] = []

    control_total = 0
    control_fp = 0
    contradiction_total = 0
    contradiction_tp = 0

    for cid, name, category, expected_status, expected_type, fcase in suite:
        ct0 = time.perf_counter()
        report = analyze_case(fcase)
        rt = round((time.perf_counter() - ct0) * 1000.0, 2)

        status_ok = report.global_status == expected_status
        type_ok = True
        detail = f"Status={report.global_status}"

        if expected_type == "city":
            statuses=[p.status for p in report.optical_proofs]
            type_ok=(len(fcase.obstacles) >= (17 if fcase.id=="times" else 56)
                     and statuses==["BLOCKED_STATIC","BLOCKED_DYNAMIC","CLEAR"]
                     and report.optical_proofs[1].occluder_id=="BUS")
            detail=f"{len(fcase.obstacles)} buildings · {', '.join(statuses)}"
        elif expected_type=="joint":
            type_ok=any(len(p.claim_ids)==3 and p.min_total_drift_sec for p in report.kinematic_contradictions)
            detail="Joint clock window test"
        elif expected_type == "sensor":
            type_ok = any(not p.plausible for p in report.optical_proofs)
            detail = report.optical_proofs[0].measurement
        elif expected_type == "optical_static":
            type_ok = any(p.status == "BLOCKED_STATIC" for p in report.optical_proofs)
            detail = f"StaticHits={sum(1 for p in report.optical_proofs if p.status == 'BLOCKED_STATIC')}"
        elif expected_type == "optical_dynamic":
            type_ok = any(p.status == "BLOCKED_DYNAMIC" for p in report.optical_proofs)
            detail = f"DynamicHits={sum(1 for p in report.optical_proofs if p.status == 'BLOCKED_DYNAMIC')}"
        elif expected_type == "kinematic":
            type_ok = len(report.kinematic_contradictions) > 0
            if type_ok:
                kp = report.kinematic_contradictions[0]
                detail = f"Nav={kp.navigable_distance_m}m vs Euclid={kp.euclidean_distance_m}m, Drift=+{kp.min_clock_drift_sec}s"
        elif expected_type == "maxsat":
            mcs = set(report.maxsat.minimal_correction_set)
            kept = set(report.maxsat.consistent_claim_ids)
            if cid == "B24":
                type_ok = ("C1" in kept and "C5" in kept and {"C2", "C3", "C4"}.issubset(mcs))
            elif cid == "B25":
                type_ok = ("M1" in kept and {"M2", "M3"}.issubset(mcs))
            detail = f"Kept={sorted(kept)}, MCS={sorted(mcs)}"
        elif expected_type == "multi":
            type_ok = (
                len(report.kinematic_contradictions) >= 1
                and any(p.status == "BLOCKED_STATIC" for p in report.optical_proofs)
                and any(p.status == "BLOCKED_DYNAMIC" for p in report.optical_proofs)
            )
            detail = f"Kin={len(report.kinematic_contradictions)}, Opt={len(report.optical_proofs)}"

        passed = status_ok and type_ok

        if expected_status == "CONSISTENT_SAT":
            control_total += 1
            if report.global_status != "CONSISTENT_SAT":
                control_fp += 1
        else:
            contradiction_total += 1
            if passed:
                contradiction_tp += 1

        results.append(
            BenchmarkCaseResult(
                id=cid,
                name=name,
                category=category,
                expected_status=expected_status,
                actual_status=report.global_status,
                expected_contradiction_type=expected_type,
                passed=passed,
                runtime_ms=rt,
                detail=detail,
            )
        )

    passed_count = sum(1 for r in results if r.passed)
    extracted, samples = extraction_score()
    total_rt = round((time.perf_counter() - t0) * 1000.0, 2)

    return BenchmarkSuiteReport(
        extraction_evaluation=recorded(),
        control_count=control_total, extraction_passed=extracted, extraction_total=samples,
        total_cases=len(results),
        passed_cases=passed_count,
        accuracy_pct=round(100.0 * passed_count / max(len(results), 1), 1),
        control_false_positive_rate_pct=round(100.0 * control_fp / max(control_total, 1), 1),
        contradiction_recall_pct=round(100.0 * contradiction_tp / max(contradiction_total, 1), 1),
        total_runtime_ms=total_rt,
        results=results,
    )
