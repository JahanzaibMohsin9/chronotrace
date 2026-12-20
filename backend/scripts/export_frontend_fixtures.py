"""Write the scenes and backend proofs the frontend unit tests compare against.

Run from backend/ after changing cases, scenes or geometry:
    .venv/Scripts/python -m scripts.export_frontend_fixtures
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

from app.cases import get_all_cases
from app.geometry import cast_sightline_at_t
from app.models import Vec3
from app.scenes import PRESETS, preset
from app.solver import analyze_case

FIXTURES = Path(__file__).resolve().parents[2] / "frontend/src/lib/__fixtures__"
OUT = FIXTURES / "scenes.json"
REPORT = FIXTURES / "flagship-report.json"
PROOF_FIELDS = (
    "claim_id",
    "t_eval_sec",
    "origin",
    "target",
    "status",
    "hit_distance_m",
    "occluder_id",
    "occluder_name",
    "measurement",
)

RANDOM_RAYS = 60


def random_rays(case, rng: random.Random) -> list[dict]:
    """Seeded rays across the scene, cast by the backend, for parity checks."""
    b = case.bounds
    times = [0.0, case.duration_sec / 2, case.duration_sec] + [
        k.t for o in case.dynamic_occluders for k in o.keyframes
    ]
    rays = []
    for _ in range(RANDOM_RAYS):
        origin = Vec3(x=rng.uniform(b.min_x, b.max_x), y=rng.uniform(0.3, 18), z=rng.uniform(b.min_z, b.max_z))
        target = Vec3(x=rng.uniform(b.min_x, b.max_x), y=rng.uniform(0.3, 18), z=rng.uniform(b.min_z, b.max_z))
        t = rng.choice(times)
        rays.append(_record(case, origin, target, t))
    # Rays aimed through each moving occluder, so dynamic hits are covered too.
    for dyn in case.dynamic_occluders:
        for k in dyn.keyframes[:4]:
            angle = rng.uniform(0, 6.283)
            dx, dz = 25 * math.cos(angle), 25 * math.sin(angle)
            y = k.y + dyn.size.height * rng.uniform(0.2, 0.8)
            origin = Vec3(x=k.x + dx, y=y, z=k.z + dz)
            target = Vec3(x=k.x - dx, y=y, z=k.z - dz)
            rays.append(_record(case, origin, target, k.t))
    return rays


def _record(case, origin: Vec3, target: Vec3, t: float) -> dict:
    hit = cast_sightline_at_t(origin, target, case.obstacles, case.dynamic_occluders, t)
    return {
        "t": t,
        "origin": origin.model_dump(),
        "target": target.model_dump(),
        "status": hit["status"],
        "hit_distance_m": hit["hit_distance_m"],
        "occluder_name": hit["occluder_name"],
    }


def main() -> None:
    rng = random.Random(20261220)
    scenes = [*get_all_cases(), *(preset(key) for key in sorted(PRESETS))]
    rows = []
    for case in scenes:
        report = analyze_case(case)
        rows.append(
            {
                "case": case.model_dump(mode="json"),
                "global_status": report.global_status,
                "rays": random_rays(case, rng),
                "proofs": [
                    {k: v for k, v in p.model_dump(mode="json").items() if k in PROOF_FIELDS}
                    for p in report.optical_proofs
                ],
            }
        )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(rows, separators=(",", ":")) + "\n", encoding="utf-8")
    # The full flagship report drives the Director briefing tests.
    flagship = scenes[0]
    REPORT.write_text(
        json.dumps(analyze_case(flagship).model_dump(mode="json"), separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(rows)} scenes to {OUT} and the {flagship.id} report to {REPORT.name}")


if __name__ == "__main__":
    main()
