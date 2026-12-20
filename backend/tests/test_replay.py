from app.cases import build_harbor_street_case, build_consistent_control_case
from app.models import Camera, Vec3
from app.solver import analyze_case, _Z3_LOCK
import z3


def test_certificate_and_counterfactuals():
    case = build_harbor_street_case()
    k = analyze_case(case).kinematic_contradictions[0]
    assert k.reach
    with _Z3_LOCK:
        s = z3.Solver()
        s.from_string(k.z3_smt_trace)
        assert s.check() == z3.unsat
        del s
    for speed in (False, True):
        trial = case.model_copy(deep=True)
        for c in trial.claims[:2]:
            if speed:
                c.max_speed_override_mps = k.required_speed_mps
            else:
                c.uncertainty_sec += k.min_clock_drift_sec
        assert not analyze_case(trial).kinematic_contradictions


def test_sensor_cone_and_physical_assumptions():
    case = build_consistent_control_case()
    claim = case.claims[0]
    claim.camera = Camera(position=Vec3(x=0, y=1.65, z=14), yaw=180)
    assert not analyze_case(case).optical_proofs[0].in_frame
    claim.camera.yaw = 0
    assert analyze_case(case).optical_proofs[0].in_frame
    claim.check = 'plate'
    claim.night = True
    assert not analyze_case(case).optical_proofs[0].plausible
    claim.check = 'sound'
    assert analyze_case(case).optical_proofs[0].plausible
    claim.ambient_db = 85
    assert not analyze_case(case).optical_proofs[0].plausible

