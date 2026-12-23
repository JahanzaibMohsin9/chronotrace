from __future__ import annotations

import math
import time
from collections import defaultdict
from typing import Optional

import z3

from .geometry import (
    reach_field,
    compute_navigable_shortest_path,
    evaluate_observation_claim,
)
from .counsel import briefs
from .models import (
    AmbiguityAlert,
    AnalysisReport,
    Claim,
    ForensicCase,
    KinematicProof,
    MaxSATResult,
    RayHitProof,
    SourceCredibility,
    Vec2,
)

TRANSPORT_SPEED_CAP_MPS: dict[str, float] = {
    "walk": 2.2,  # Brisk human walking upper bound (~7.9 km/h)
    "indoor_walk": 2.0,  # Indoor hallway brisk walk (~7.2 km/h)
    "run": 5.5,  # Fast sustained human run (~19.8 km/h)
    "vehicle": 18.0,  # Urban street driving (~65 km/h)
}


def _claim_effective_speed(
    claim_a: Claim, claim_b: Claim, actor_default: float
) -> float:
    """Select the generous upper-bound physical speed between two claims for the same actor."""
    speeds = [actor_default]
    for c in (claim_a, claim_b):
        if c.max_speed_override_mps is not None:
            speeds.append(c.max_speed_override_mps)
        elif c.transport_mode in TRANSPORT_SPEED_CAP_MPS:
            speeds.append(TRANSPORT_SPEED_CAP_MPS[c.transport_mode])
    # If either claim explicitly allows vehicle, allow vehicle speed; otherwise cap at max declared human speed
    if claim_a.transport_mode == "vehicle" or claim_b.transport_mode == "vehicle":
        return max(speeds)
    # Be fair (generous to the witness) within non-vehicle modes
    non_veh = [
        c.max_speed_override_mps
        if c.max_speed_override_mps is not None
        else TRANSPORT_SPEED_CAP_MPS.get(c.transport_mode, actor_default)
        for c in (claim_a, claim_b)
    ]
    return max(non_veh) if non_veh else actor_default


def _to_float(val: z3.ExprRef) -> float:
    if z3.is_rational_value(val):
        return float(val.numerator_as_long()) / float(val.denominator_as_long())
    if z3.is_int_value(val):
        return float(val.as_long())
    try:
        return float(val.as_decimal(6).rstrip("?"))
    except Exception:
        return 0.0


def _solve_kinematic_pair_z3(
    ctx: z3.Context,
    c1: Claim,
    c2: Claim,
    actor_name: str,
    lm1_name: str,
    lm2_name: str,
    euclidean_dist: float,
    nav_dist: float,
    effective_dist: float,
    nav_path: list[Vec2],
    max_speed: float,
) -> Optional[KinematicProof]:
    """
    Pass 1 (Z3 SMT Unsat Core) + Pass 2 (Z3 Optimize Parametric Clock-Drift Sensitivity)
    for a pair of spatio-temporal claims placing the same actor at two landmarks.
    """
    dt_min_required = effective_dist / max(max_speed, 0.1)
    t1_lo = c1.t_center_sec - c1.uncertainty_sec
    t1_hi = c1.t_center_sec + c1.uncertainty_sec
    t2_lo = c2.t_center_sec - c2.uncertainty_sec
    t2_hi = c2.t_center_sec + c2.uncertainty_sec

    # Pass 1: Z3 SMT Solver with assert_and_track to extract formal UNSAT core
    s = z3.Solver(ctx=ctx)
    s.set(unsat_core=True)
    t1 = z3.Real(f"t_{c1.id}", ctx=ctx)
    t2 = z3.Real(f"t_{c2.id}", ctx=ctx)

    lbl_c1 = f"CLAIM_{c1.id}_WINDOW[{t1_lo:.0f},{t1_hi:.0f}]"
    lbl_c2 = f"CLAIM_{c2.id}_WINDOW[{t2_lo:.0f},{t2_hi:.0f}]"
    lbl_kin = f"NAV_KINEMATICS(abs(t1-t2)>={dt_min_required:.1f}s)"

    s.assert_and_track(z3.And(t1 >= t1_lo, t1 <= t1_hi, ctx), lbl_c1)
    s.assert_and_track(z3.And(t2 >= t2_lo, t2 <= t2_hi, ctx), lbl_c2)
    s.assert_and_track(
        z3.Or(t2 - t1 >= dt_min_required, t1 - t2 >= dt_min_required, ctx),
        lbl_kin,
    )

    if s.check() == z3.sat:
        return None

    core_labels = [str(x) for x in s.unsat_core()]

    # Pass 2: Z3 Optimize parametric sensitivity — minimum extra clock drift (per claim) to restore SAT
    opt = z3.Optimize(ctx=ctx)
    t1_p = z3.Real("t1_p", ctx=ctx)
    t2_p = z3.Real("t2_p", ctx=ctx)
    drift = z3.Real("clock_drift_sec", ctx=ctx)
    opt.add(drift >= 0)
    opt.add(t1_p >= t1_lo - drift, t1_p <= t1_hi + drift)
    opt.add(t2_p >= t2_lo - drift, t2_p <= t2_hi + drift)
    opt.add(z3.Or(t2_p - t1_p >= dt_min_required, t1_p - t2_p >= dt_min_required, ctx))
    opt.minimize(drift)
    min_drift_sec = 0.0
    if opt.check() == z3.sat:
        min_drift_sec = math.ceil(_to_float(opt.model()[drift]) * 100) / 100

    # Maximum physically available time across the full uncertainty intervals
    max_available = round(max(abs(t2_hi - t1_lo), abs(t1_hi - t2_lo)), 2)
    speed = z3.Real("speed_mps", ctx=ctx)
    speed_opt = z3.Optimize(ctx=ctx)
    speed_opt.add(speed >= 0, speed * max_available >= effective_dist)
    speed_opt.minimize(speed)
    req_speed = (
        math.ceil(_to_float(speed_opt.model()[speed]) * 100) / 100
        if speed_opt.check() == z3.sat
        else 0
    )

    # Keep the tracked assumptions active when replayed outside the Python solver.
    smt_trace = (
        s.sexpr()
        + "\n"
        + "\n".join(
            f"(assert {z3.Bool(name, ctx=ctx).sexpr()})"
            for name in (lbl_c1, lbl_c2, lbl_kin)
        )
        + "\n(check-sat)"
    )

    explanation = (
        f"{actor_name} cannot travel from {lm1_name} to {lm2_name} "
        f"({nav_dist:.1f}m navigable path around obstacles vs. {euclidean_dist:.1f}m straight-line) "
        f"within the maximum allowed {max_available:.1f}s window. At max speed {max_speed:.1f} m/s, "
        f"travel requires ≥ {dt_min_required:.1f}s (would require {req_speed:.2f} m/s, or ≥ ±{min_drift_sec:.1f}s "
        f"unaccounted clock drift on both timestamps)."
    )

    return KinematicProof(
        contradiction_id=f"KIN-{c1.id}-{c2.id}",
        actor_id=c1.actor_id,
        actor_name=actor_name,
        claim_ids=[c1.id, c2.id],
        unsat_core_labels=core_labels,
        from_landmark_id=c1.landmark_id,
        from_landmark_name=lm1_name,
        to_landmark_id=c2.landmark_id,
        to_landmark_name=lm2_name,
        euclidean_distance_m=round(euclidean_dist, 2),
        navigable_distance_m=round(nav_dist, 2),
        navigable_path=nav_path,
        t1_interval=(round(t1_lo, 1), round(t1_hi, 1)),
        t2_interval=(round(t2_lo, 1), round(t2_hi, 1)),
        max_available_time_sec=max_available,
        min_required_time_sec=round(dt_min_required, 2),
        max_speed_mps=round(max_speed, 2),
        required_speed_mps=req_speed,
        min_clock_drift_sec=min_drift_sec,
        z3_smt_trace=smt_trace,
        explanation=explanation,
    )


def analyze_case(
    case: ForensicCase, t_focus_sec: Optional[float] = None, progress=None
) -> AnalysisReport:
    """Each request owns its Z3 arena. Only plain Python data leaves the call."""
    ctx = z3.Context()
    t0 = time.perf_counter()

    lm_map = {lm.id: lm for lm in case.landmarks}
    actor_map = {a.id: a for a in case.actors}
    enabled_claims = [c for c in case.claims if c.enabled]
    # Negations, directions, hearsay and unusable times are recorded, not tested.
    active_claims = [c for c in enabled_claims if not c.untested_reason]

    # 1. Optical 3D Raycasting Proofs for all observation claims
    optical_proofs: list[RayHitProof] = []
    optically_falsified_ids: set[str] = set()
    for claim in active_claims:
        if claim.claim_type == "observation":
            proof = evaluate_observation_claim(case, claim, t_override=None)
            if proof is not None:
                optical_proofs.append(proof)
                if not proof.plausible:
                    optically_falsified_ids.add(claim.id)
                elif claim.check == "sound":
                    continue
                elif proof.status == "BLOCKED_STATIC":
                    optically_falsified_ids.add(claim.id)
                elif proof.status == "BLOCKED_DYNAMIC":
                    # The claim can still be true if the view opens at any moment
                    # inside its own time window.
                    opens = proof.nearest_clear
                    if (
                        opens is None
                        or abs(opens - claim.t_center_sec) > claim.uncertainty_sec + 1e-9
                    ):
                        optically_falsified_ids.add(claim.id)

    if progress:
        progress(4, optical_proofs)

    # 2. Navigable-Path Kinematic Verification (Pass 1 UNSAT Core + Pass 2 Sensitivity Margin)
    claims_by_actor: dict[str, list[Claim]] = defaultdict(list)
    for c in active_claims:
        # Exclude optically impossible observations from generating spurious secondary kinematic pairs
        # unless no other claims exist—actually, keep all non-optically-falsified claims for clean separation!
        if c.id not in optically_falsified_ids:
            claims_by_actor[c.actor_id].append(c)

    path_cache: dict[tuple[str, str], tuple[float, float, list[Vec2]]] = {}

    def get_pair_geometry(
        lm_id_1: str, lm_id_2: str
    ) -> tuple[float, float, list[Vec2]]:
        key = (lm_id_1, lm_id_2)
        if key in path_cache:
            return path_cache[key]
        l1, l2 = lm_map[lm_id_1], lm_map[lm_id_2]
        euclid = math.hypot(
            l2.position.x - l1.position.x, l2.position.z - l1.position.z
        )
        nav_dist, waypoints = compute_navigable_shortest_path(
            case,
            Vec2(x=l1.position.x, z=l1.position.z),
            Vec2(x=l2.position.x, z=l2.position.z),
        )
        # Ensure navigable distance is at least Euclidean (numerical safety)
        nav_dist = max(nav_dist, euclid)
        path_cache[key] = (euclid, nav_dist, waypoints)
        path_cache[(lm_id_2, lm_id_1)] = (euclid, nav_dist, list(reversed(waypoints)))
        return path_cache[key]

    kinematic_contradictions: list[KinematicProof] = []
    kinematic_edges: list[tuple[Claim, Claim, float]] = []  # (c1, c2, dt_min_required)

    for actor_id, actor_claims in claims_by_actor.items():
        actor = actor_map.get(actor_id)
        actor_name = actor.name if actor else actor_id
        actor_speed = actor.max_speed_mps if actor else 2.2

        ordered = sorted(actor_claims, key=lambda c: c.t_center_sec)
        n = len(ordered)
        for i in range(n):
            for j in range(i + 1, n):
                c1, c2 = ordered[i], ordered[j]
                if c1.landmark_id not in lm_map or c2.landmark_id not in lm_map:
                    continue
                if c1.landmark_id == c2.landmark_id:
                    continue
                l1, l2 = lm_map[c1.landmark_id], lm_map[c2.landmark_id]
                euclid, nav_dist, waypoints = get_pair_geometry(
                    c1.landmark_id, c2.landmark_id
                )
                # Fairly subtract landmark spatial uncertainty radii so close landmarks don't false-trigger
                effective_dist = max(0.0, nav_dist - (l1.radius + l2.radius))
                if effective_dist <= 0.5:
                    continue
                max_speed = _claim_effective_speed(c1, c2, actor_speed)
                dt_min_required = effective_dist / max(max_speed, 0.1)
                kinematic_edges.append((c1, c2, dt_min_required))

                k_proof = _solve_kinematic_pair_z3(
                    ctx,
                    c1=c1,
                    c2=c2,
                    actor_name=actor_name,
                    lm1_name=l1.name,
                    lm2_name=l2.name,
                    euclidean_dist=euclid,
                    nav_dist=nav_dist,
                    effective_dist=effective_dist,
                    nav_path=waypoints,
                    max_speed=max_speed,
                )
                if k_proof is not None:
                    k_proof.reach = reach_field(case, l1, l2)
                    # Include the exact midpoint of the radius-adjusted smoothed route.
                    if nav_dist < 9999:
                        remaining = l1.radius + effective_dist / 2
                        for a, b in zip(waypoints, waypoints[1:]):
                            length = math.hypot(b.x - a.x, b.z - a.z)
                            if length and remaining <= length:
                                f = remaining / length
                                k_proof.reach.append(
                                    (
                                        a.x + f * (b.x - a.x),
                                        a.z + f * (b.z - a.z),
                                        effective_dist / 2,
                                        effective_dist / 2,
                                    )
                                )
                                break
                            remaining -= length
                    kinematic_contradictions.append(k_proof)

    # 3. Pass 3: Unified Global Z3 Optimize (Weighted MaxSAT) Minimal Correction Set
    opt = z3.Optimize(ctx=ctx)
    b_vars: dict[str, z3.BoolRef] = {}
    t_vars: dict[str, z3.ArithRef] = {}

    for c in active_claims:
        bv = z3.Bool(f"keep_{c.id}", ctx=ctx)
        tv = z3.Real(f"time_{c.id}", ctx=ctx)
        b_vars[c.id] = bv
        t_vars[c.id] = tv

        # Timestamp sits inside claimed uncertainty interval if claim is kept
        opt.add(
            z3.Implies(
                bv,
                z3.And(
                    tv >= c.t_center_sec - c.uncertainty_sec,
                    tv <= c.t_center_sec + c.uncertainty_sec,
                    ctx,
                ),
                ctx=ctx,
            )
        )

        # Optical falsification is a hard physical impossibility
        if c.id in optically_falsified_ids:
            opt.add(z3.Not(bv, ctx=ctx))

        # Weighted MaxSAT soft preference: preserve hard sensors > independent witnesses > suspect alibis
        if c.is_hard_evidence or c.source_type in (
            "sensor",
            "gps",
            "keycard",
            "camera",
        ):
            weight = 10
        elif c.source_type == "suspect":
            weight = 2
        else:
            weight = 3
        opt.add_soft(bv, weight=weight)

    # Add all pairwise kinematic constraints across kept claims (captures multi-hop chain contradictions too!)
    for c1, c2, dt_min_req in kinematic_edges:
        opt.add(
            z3.Implies(
                z3.And(b_vars[c1.id], b_vars[c2.id], ctx),
                z3.Or(
                    t_vars[c2.id] - t_vars[c1.id] >= dt_min_req,
                    t_vars[c1.id] - t_vars[c2.id] >= dt_min_req,
                    ctx,
                ),
                ctx=ctx,
            )
        )

    minimal_correction_set: list[str] = []
    consistent_claim_ids: list[str] = []

    if opt.check() == z3.sat:
        model = opt.model()
        for c in active_claims:
            val = model.evaluate(b_vars[c.id], model_completion=True)
            if z3.is_true(val):
                consistent_claim_ids.append(c.id)
            else:
                minimal_correction_set.append(c.id)
    else:
        minimal_correction_set = [c.id for c in active_claims]

    for actor_id, group in claims_by_actor.items():
        if len(group) < 3 or not any(q.id in minimal_correction_set for q in group):
            continue
        if any(k.actor_id == actor_id for k in kinematic_contradictions):
            continue
        actor = actor_map.get(actor_id)
        chain = _chain_proof(
            ctx,
            case,
            group,
            actor.name if actor else actor_id,
            [(a, b, dt) for a, b, dt in kinematic_edges if a.actor_id == actor_id],
            get_pair_geometry,
        )
        if chain:
            kinematic_contradictions.append(chain)

    # Build Source Credibility breakdown
    by_source: dict[str, list[Claim]] = defaultdict(list)
    for c in active_claims:
        by_source[c.source_id].append(c)

    mcs_set = set(minimal_correction_set)
    source_credibility: list[SourceCredibility] = []
    for src_id, src_claims in by_source.items():
        total_c = len(src_claims)
        bad_c = sum(1 for c in src_claims if c.id in mcs_set)
        score = round(100.0 * (total_c - bad_c) / max(total_c, 1), 1)
        source_credibility.append(
            SourceCredibility(
                source_id=src_id,
                source_name=src_claims[0].source_name,
                source_type=src_claims[0].source_type,
                total_claims=total_c,
                contradicted_claims=bad_c,
                in_minimal_correction_set=bad_c > 0,
                retained_pct=score,
            )
        )
    source_credibility.sort(key=lambda s: (s.retained_pct, s.source_name))

    global_status = (
        "CONTRADICTION_UNSAT"
        if (
            len(minimal_correction_set) > 0
            or len(kinematic_contradictions) > 0
            or len(optically_falsified_ids) > 0
        )
        else "CONSISTENT_SAT"
    )

    if global_status == "CONSISTENT_SAT":
        maxsat_summary = (
            f"All {len(active_claims)} active claims are mutually consistent "
            f"with 3D scene geometry, navigable obstacle paths, and declared time uncertainty bounds."
        )
    else:
        maxsat_summary = (
            f"Removing {len(minimal_correction_set)} claim(s) "
            f"({', '.join(minimal_correction_set)}) restores consistency under the model "
            f"across the remaining {len(consistent_claim_ids)} claim(s)."
        )

    ambiguity_alerts = [
        AmbiguityAlert(
            claim_id=c.id,
            source_name=c.source_name,
            note=note,
            verbatim_quote=c.verbatim_quote,
        )
        for c in enabled_claims
        for note in c.ambiguity_notes
    ]

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    report = AnalysisReport(
        case_id=case.id,
        global_status=global_status,
        total_claims_evaluated=len(active_claims),
        kinematic_contradictions=kinematic_contradictions,
        optical_proofs=optical_proofs,
        maxsat=MaxSATResult(
            global_status=global_status,
            minimal_correction_set=minimal_correction_set,
            consistent_claim_ids=consistent_claim_ids,
            source_credibility=source_credibility,
            summary=maxsat_summary,
        ),
        ambiguity_alerts=ambiguity_alerts,
        solver_runtime_ms=elapsed_ms,
    )

    report.briefs = briefs(report)
    return report


def _chain_proof(ctx, case, claims, name, edges, geometry):
    """Recheck all kept-together constraints, including non-adjacent pairs.

    Preserve the disjunction used by MaxSAT when clock windows overlap. Sorting
    the stops is for the displayed itinerary only.
    """
    ordered = sorted(claims, key=lambda q: q.t_center_sec)
    landmarks = {p.id: p for p in case.landmarks}
    solver = z3.Solver(ctx=ctx)
    labels = []

    def track(expr, label):
        flag = z3.Bool(label, ctx=ctx)
        solver.assert_and_track(expr, flag)
        labels.append(flag)

    times = {c.id: z3.Real(f"t_{c.id}", ctx=ctx) for c in ordered}
    opt = z3.Optimize(ctx=ctx)
    total = z3.Optimize(ctx=ctx)
    bound = z3.Real("common_drift", ctx=ctx)
    opt.add(bound >= 0)
    shifts = []
    for q in ordered:
        t = times[q.id]
        lo, hi = q.t_center_sec - q.uncertainty_sec, q.t_center_sec + q.uncertainty_sec
        track(z3.And(t >= lo, t <= hi, ctx), f"window_{q.id}")
        opt.add(t >= lo - bound, t <= hi + bound)
        d = z3.Real("drift_" + q.id, ctx=ctx)
        total.add(d >= 0, t >= lo - d, t <= hi + d)
        shifts.append(d)
    for a, b, dt in edges:
        diff = times[b.id] - times[a.id]
        rule = z3.Or(diff >= dt, -diff >= dt, ctx)
        track(rule, f"travel_{a.id}_{b.id}")
        opt.add(rule)
        total.add(rule)
    if solver.check() != z3.unsat:
        return None
    core = [str(v) for v in solver.unsat_core()]
    trace = (
        solver.sexpr()
        + "\n"
        + "\n".join(f"(assert {l.sexpr()})" for l in labels)
        + "\n(check-sat)"
    )
    opt.minimize(bound)
    total.minimize(z3.Sum(shifts))
    if opt.check() != z3.sat or total.check() != z3.sat:
        raise RuntimeError("Could not compute chain sensitivity")
    common = math.ceil(_to_float(opt.model()[bound]) * 100) / 100
    minimum = _to_float(total.model().eval(z3.Sum(shifts)))
    route = []
    nav = direct = required = 0.0
    reach = []
    speeds = []
    for a, b in zip(ordered, ordered[1:]):
        first, last = landmarks[a.landmark_id], landmarks[b.landmark_id]
        euclid, length, path = geometry(first.id, last.id)
        route.extend(path[1:] if route else path)
        direct += euclid
        nav += length
        speeds.append(_claim_effective_speed(a, b, 2.2))
        required += max(0, length - first.radius - last.radius) / max(0.1, speeds[-1])
    # Sample the reported itinerary itself. At a stop, respect its earliest
    # and latest permitted times as well as all preceding and following legs.
    start, end = ordered[0], ordered[-1]
    early = start.t_center_sec - start.uncertainty_sec
    late = end.t_center_sec + end.uncertainty_sec
    forward = [early]
    backward = [late]
    legs = []
    for a, b, speed in zip(ordered, ordered[1:], speeds):
        _, length, path = geometry(a.landmark_id, b.landmark_id)
        dt = max(
            0,
            length - landmarks[a.landmark_id].radius - landmarks[b.landmark_id].radius,
        ) / max(0.1, speed)
        legs.append((path, dt))
        forward.append(max(forward[-1] + dt, b.t_center_sec - b.uncertainty_sec))
    for a, (_, dt) in zip(reversed(ordered[:-1]), reversed(legs)):
        backward.insert(0, min(backward[0] - dt, a.t_center_sec + a.uncertainty_sec))
    for i, (path, dt) in enumerate(legs):
        lengths = [math.hypot(a.x - b.x, a.z - b.z) for a, b in zip(path, path[1:])]
        length = sum(lengths)
        walked = 0
        for a, b, segment in zip(path, path[1:], lengths):
            count = max(1, math.ceil(segment))
            for j in range(count + 1):
                f = j / count
                part = dt * (walked + segment * f) / max(length, 1e-9)
                reach.append(
                    (
                        a.x + (b.x - a.x) * f,
                        a.z + (b.z - a.z) * f,
                        (forward[i] - early + part) * max(speeds),
                        (late - backward[i + 1] + dt - part) * max(speeds),
                    )
                )
            walked += segment

    def window(q):
        return q.t_center_sec - q.uncertainty_sec, q.t_center_sec + q.uncertainty_sec

    ids = [q.id for q in ordered]
    return KinematicProof(
        reach=reach,
        contradiction_id="CHAIN-" + "-".join(ids),
        actor_id=start.actor_id,
        actor_name=name,
        claim_ids=ids,
        unsat_core_labels=core,
        from_landmark_id=start.landmark_id,
        from_landmark_name=landmarks[start.landmark_id].name,
        to_landmark_id=end.landmark_id,
        to_landmark_name=landmarks[end.landmark_id].name,
        euclidean_distance_m=round(direct, 2),
        navigable_distance_m=round(nav, 2),
        navigable_path=route,
        t1_interval=window(start),
        t2_interval=window(end),
        max_available_time_sec=window(end)[1] - window(start)[0],
        min_required_time_sec=round(required, 2),
        max_speed_mps=max(speeds),
        required_speed_mps=0,
        min_clock_drift_sec=common,
        min_total_drift_sec=round(minimum, 6),
        z3_smt_trace=trace,
        explanation=f"{name} · {len(ids)} stops along {nav:.2f} m. Every pair fits separately. "
        f"No joint schedule exists. Minimum total clock adjustment {minimum:.2f} s "
        f"or widen every window by {common:.2f} s.",
    )
