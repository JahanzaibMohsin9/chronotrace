"""Additional test fixtures with independently chosen physical expectations."""

from math import pi, hypot

from .cases import (
    build_consistent_control_case,
    build_harbor_street_case,
    build_meridian_gallery_case,
)
from .models import Camera, Vec3, MotionKeyframe
from .scenes import PRESETS, preset, floorplan


def additional_cases():
    def row(title, group, case, failure=""):
        return (
            title,
            group,
            "CONTRADICTION_UNSAT" if failure else "CONSISTENT_SAT",
            failure or "control",
            case,
        )

    def baseline():
        c = build_consistent_control_case()
        c.claims = c.claims[:1]
        return c

    for index, key in enumerate(PRESETS):
        c = preset(key)
        # Cross the midpoint of a surveyed edge, or pass above the roof.
        block = max(c.obstacles, key=lambda o: o.size.width * o.size.depth)
        c.claims = c.claims[:1]
        c.dynamic_occluders = []
        pts = block.footprint
        a, b = max(
            zip(pts, pts[1:] + pts[:1]),
            key=lambda p: hypot(p[0].x - p[1].x, p[0].z - p[1].z),
        )
        x, z = (a.x + b.x) / 2, (a.z + b.z) / 2
        dx, dz = (a.z - b.z) / 4, (b.x - a.x) / 4
        y = (
            max(o.size.height for o in c.obstacles) + 1
            if index % 2
            else block.size.height / 2
        )
        c.claims[0].observer_pos_override = Vec3(x=x - dx, y=y, z=z - dz)
        c.claims[0].target_pos_override = Vec3(x=x + dx, y=y, z=z + dz)
        yield row(
            c.title + (" roof clearance" if index % 2 else " facade hit"),
            "osm_prism",
            c,
            "" if index % 2 else "optical_static",
        )

    for name, yaw, distance in [
        ("Inside frame", 0, 50),
        ("Reverse view", 180, 50),
        ("Outside range", 0, 10),
    ]:
        c = baseline()
        c.claims[0].source_type = "camera"
        c.claims[0].camera = Camera(
            position=Vec3(x=0, y=2, z=14), yaw=yaw, range_m=distance
        )
        yield row(name, "cctv", c, "sensor" if yaw or distance < 28 else "")

    for name, night in [
        ("face", False),
        ("face", True),
        ("plate", False),
        ("plate", True),
    ]:
        c = baseline()
        q = c.claims[0]
        q.night = night
        q.check = name
        yield row(
            name.title() + (" at night" if night else " by day"),
            "angular",
            c,
            "sensor" if night else "",
        )

    for level, loss in [(100, 10), (75, 10), (95, 40)]:
        c = build_meridian_gallery_case()
        c.claims = [q for q in c.claims if q.id == "M3"]
        q = c.claims[0]
        q.check = "sound"
        q.source_db = level
        q.loss_per_wall_db = loss
        yield row(
            f"Partition · {level} dB source, {loss} dB loss",
            "sound",
            c,
            "" if level == 100 else "sensor",
        )

    for angle, x in [(pi / 2, 3), (pi / 4, 3), (-pi / 3, 1)]:
        c = baseline()
        c.claims[0].uncertainty_sec = 0
        v = build_harbor_street_case().dynamic_occluders[0]
        v.keyframes = [MotionKeyframe(x=x, z=0, t=0, yaw=angle)]
        c.dynamic_occluders = [v]
        yield row(
            f"Truck yaw {angle * 180 / pi:.0f}°",
            "oriented_box",
            c,
            "" if x == 3 and angle == pi / 2 else "optical_dynamic",
        )

    for y in [1.6, 3.5, 5.6, 8.5]:
        c = build_meridian_gallery_case()
        c.claims = [q for q in c.claims if q.id == "M3"]
        c.claims[0].observer_pos_override = Vec3(x=-8, y=y, z=-16)
        c.claims[0].target_pos_override = Vec3(x=10, y=y, z=-16)
        yield row(
            f"Gallery floor sightline at {y} m",
            "multi_floor",
            c,
            "optical_static" if y < 4.2 else "",
        )

    for count, interval in [(3, 4), (3, 30), (4, 5), (4, 25)]:
        c = baseline()
        q = c.claims[0]
        ids = [
            "LM_CROSSWALK_NORTH",
            "LM_LIBRARY_STEPS",
            "LM_BENCH_SOUTH",
            "LM_CROSSWALK_NORTH",
        ]
        c.claims = [
            q.model_copy(
                update=dict(
                    id=f"STEP{i}",
                    claim_type="presence",
                    observer_id=None,
                    landmark_id=lm,
                    t_center_sec=i * interval,
                    uncertainty_sec=0,
                )
            )
            for i, lm in enumerate(ids[:count])
        ]
        yield row(
            f"{count} stops at {interval} s intervals",
            "chain",
            c,
            "kinematic" if interval < 10 else "",
        )

    for key in ("times", "shibuya"):
        c = preset(key)
        yield row(c.title + " · street, deck and bus", "osm_prism", c, "city")
    yield row("Reading room wall extrusion", "floorplan", floorplan(), "optical_static")
    yield row(
        "Three stops with incompatible shared clock", "chain", chain_case(), "joint"
    )


def chain_case():
    c = build_consistent_control_case()
    source = c.claims[1]
    c.claims = []
    for i, (x, t, unc) in enumerate([(0, 0, 0), (20, 5, 5), (2, 10, 0)]):
        lm = c.landmarks[i]
        lm.position = Vec3(x=x, y=0, z=14)
        lm.radius = 0
        lm.name = f"Stop {i + 1}"
        c.claims.append(
            source.model_copy(
                update=dict(
                    id=f"STOP{i}",
                    landmark_id=lm.id,
                    t_center_sec=t,
                    uncertainty_sec=unc,
                    max_speed_override_mps=2,
                )
            )
        )
    return c


def extraction_score():
    from .extractor import extract_witness_statement
    from .models import ExtractStatementRequest

    case = build_harbor_street_case()
    examples = [
        (
            "At 20:14:55 I stood at Harbor Pharmacy Entrance and saw the sedan in First Metro Bank North Alley.",
            "ACT_SEDAN",
            "LM_PHARMACY_CORNER",
            "LM_BANK_ALLEY",
            295,
            8,
        ),
        (
            "Marcus reached Civic Parking Garage East Gate at 20:10:25.",
            "ACT_MARCUS",
            None,
            "LM_GARAGE_GATE",
            25,
            8,
        ),
        (
            "Around 20:14:15 I saw the car from Corner Café Patio at the south crosswalk.",
            "ACT_SEDAN",
            "LM_CAFE_PATIO",
            "LM_HARBOR_CROSSWALK",
            255,
            60,
        ),
        (
            "Maybe Marcus was at the corner cafe at T+5s.",
            "ACT_MARCUS",
            None,
            "LM_CAFE_PATIO",
            5,
            60,
        ),
        (
            "The sedan was at the bank alley at T+295s.",
            "ACT_SEDAN",
            None,
            "LM_BANK_ALLEY",
            295,
            20,
        ),
    ]
    passed = 0
    for text, *expected in examples:
        claims = extract_witness_statement(
            ExtractStatementRequest(
                case=case, statement_text=text, preferred_provider="offline"
            )
        ).extracted_claims
        if len(claims) == 1:
            q = claims[0]
            passed += int(
                q.quote_verified
                and [
                    q.actor_id,
                    q.observer_landmark_id,
                    q.landmark_id,
                    q.t_center_sec,
                    q.uncertainty_sec,
                ]
                == expected
            )
    return passed, len(examples)
