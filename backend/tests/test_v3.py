from itertools import combinations
import z3
import pytest
from app.solver import analyze_case
from app.scenarios import chain_case
from app.scenes import preset, floorplan
from app.cases import get_all_cases


def test_joint_unsat_with_all_pairs_sat():
    c = chain_case()
    for pair in combinations(c.claims, 2):
        assert (
            analyze_case(c.model_copy(update={"claims": list(pair)})).global_status
            == "CONSISTENT_SAT"
        )
    (k,) = analyze_case(c).kinematic_contradictions
    assert k.claim_ids == ["STOP0", "STOP1", "STOP2"]
    assert k.navigable_distance_m == 38 and k.min_total_drift_sec == 9
    assert k.min_clock_drift_sec == 4.5
    solver = z3.Solver(ctx=z3.Context())
    solver.from_string(k.z3_smt_trace)
    assert solver.check() == z3.unsat
    for claim in c.claims:
        claim.uncertainty_sec += k.min_clock_drift_sec
    assert analyze_case(c).global_status == "CONSISTENT_SAT"


@pytest.mark.parametrize("key,count", [("times", 17), ("shibuya", 56)])
def test_city_geometry(key, count):
    c = preset(key)
    assert len(c.obstacles) == count
    assert len(c.documents) == len(c.claims) == 3
    r = analyze_case(c)
    a, b, d = r.optical_proofs
    assert a.occluder_id in {o.id for o in c.obstacles if o.footprint}
    assert b.occluder_id == "BUS" and b.nearest_clear is not None
    assert d.status == "CLEAR"
    assert set(r.maxsat.minimal_correction_set) == {"P1", "P2"}


def test_floorplan_extrusion_and_marina_bounds():
    c = floorplan()
    p = analyze_case(c).optical_proofs[0]
    assert p.status == "BLOCKED_STATIC" and p.occluder_height_m == 3
    c = preset("marina")
    for p in [p for o in c.obstacles for p in o.footprint] + [
        p for road in c.roads for p in road
    ]:
        assert c.bounds.min_x + 18 <= p.x <= c.bounds.max_x - 18
        assert c.bounds.min_z + 18 <= p.z <= c.bounds.max_z - 18


def test_showcase_evidence():
    h, m, _ = get_all_cases()
    r = analyze_case(h)
    plate = r.optical_proofs[1]
    assert "night" in plate.measurement and "read every digit" in plate.verbatim_quote
    assert r.optical_proofs[-1].in_frame and r.optical_proofs[-1].origin.y == 4.8
    sound = analyze_case(m).optical_proofs[-1]
    assert sound.occluder_id == "WALL_VAULT_DIVIDER" and not sound.plausible
    assert "0.110 s" in sound.measurement
