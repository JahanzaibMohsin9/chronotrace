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
    claim.observer_landmark_id = None
    claim.camera = Camera(position=Vec3(x=0, y=1.65, z=14), yaw=180)
    assert not analyze_case(case).optical_proofs[0].in_frame
    claim.camera.yaw = 0
    assert analyze_case(case).optical_proofs[0].in_frame
    claim.check = "plate"
    claim.night = True
    assert not analyze_case(case).optical_proofs[0].plausible
    claim.check = "sound"
    assert analyze_case(case).optical_proofs[0].plausible
    claim.ambient_db = 85
    assert not analyze_case(case).optical_proofs[0].plausible


def test_prism_has_open_corners_and_a_roof():
    from app.geometry import ray_prism
    from app.models import Vec2
    from app.scenes import PRESETS, preset, floorplan

    for key in PRESETS:
        scene = preset(key)
        assert scene.obstacles and scene.roads
        assert analyze_case(scene).optical_proofs
    block = scene.obstacles[0]
    block.footprint = [Vec2(x=0, z=0), Vec2(x=6, z=0), Vec2(x=0, z=6)]
    assert ray_prism(Vec3(x=4, y=1, z=4), Vec3(x=7, y=1, z=4), block) is None
    assert ray_prism(Vec3(x=-2, y=1, z=1), Vec3(x=5, y=1, z=1), block)[0] == 2
    assert ray_prism(Vec3(x=1, y=500, z=1), Vec3(x=1, y=0, z=1), block)
    assert len(floorplan().obstacles) == 8
