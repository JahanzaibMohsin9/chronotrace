from __future__ import annotations

import heapq
import math
from typing import Optional

from .models import (
    BlockedInterval,
    Claim,
    DynamicOccluder,
    ForensicCase,
    Landmark,
    MotionKeyframe,
    Obstacle,
    RayHitProof,
    Vec2,
    Vec3,
)


def interpolate_keyframes(keyframes: list[MotionKeyframe], t: float) -> Optional[MotionKeyframe]:
    """Linearly interpolate a moving actor or dynamic occluder at timestamp t (seconds)."""
    if not keyframes:
        return None
    ordered = sorted(keyframes, key=lambda k: k.t)
    if t <= ordered[0].t:
        return ordered[0]
    if t >= ordered[-1].t:
        return ordered[-1]
    for i in range(len(ordered) - 1):
        k0, k1 = ordered[i], ordered[i + 1]
        if k0.t <= t <= k1.t:
            dt = max(k1.t - k0.t, 1e-9)
            alpha = (t - k0.t) / dt
            return MotionKeyframe(
                t=t,
                x=k0.x + alpha * (k1.x - k0.x),
                y=k0.y + alpha * (k1.y - k0.y),
                z=k0.z + alpha * (k1.z - k0.z),
                yaw=k0.yaw + alpha * (k1.yaw - k0.yaw),
            )
    return ordered[-1]


def ray_aabb_intersect(
    origin: Vec3,
    target: Vec3,
    box_min: Vec3,
    box_max: Vec3,
) -> Optional[tuple[float, Vec3]]:
    """
    Exact slab-method 3D ray-segment vs Axis-Aligned Bounding Box (AABB) intersection.
    Returns (hit_distance_m, hit_point) if the segment (origin -> target) intersects the box
    strictly between endpoints (t_param in [1e-4, 1 - 1e-4]), else None.
    """
    dx = target.x - origin.x
    dy = target.y - origin.y
    dz = target.z - origin.z
    seg_len = math.sqrt(dx * dx + dy * dy + dz * dz)
    if seg_len < 1e-6:
        return None

    t_min = 0.0
    t_max = 1.0

    for o, d, bmin, bmax in (
        (origin.x, dx, box_min.x, box_max.x),
        (origin.y, dy, box_min.y, box_max.y),
        (origin.z, dz, box_min.z, box_max.z),
    ):
        if abs(d) < 1e-9:
            if o < bmin or o > bmax:
                return None
        else:
            inv_d = 1.0 / d
            t1 = (bmin - o) * inv_d
            t2 = (bmax - o) * inv_d
            if t1 > t2:
                t1, t2 = t2, t1
            t_min = max(t_min, t1)
            t_max = min(t_max, t2)
            if t_min > t_max:
                return None

    # Ignore intersections trivially at the endpoints (e.g., witness standing touching a building wall)
    t_hit = t_min if t_min >= 1e-3 else t_max
    if t_hit < 1e-3 or t_hit > 1.0 - 1e-3:
        return None

    hit_pt = Vec3(
        x=round(origin.x + t_hit * dx, 3),
        y=round(origin.y + t_hit * dy, 3),
        z=round(origin.z + t_hit * dz, 3),
    )
    return round(t_hit * seg_len, 3), hit_pt


def ray_oriented_box_intersect(
    origin: Vec3,
    target: Vec3,
    center: Vec3,
    width: float,
    height: float,
    depth: float,
    yaw: float,
) -> Optional[tuple[float, Vec3]]:
    """
    Exact 3D ray-segment vs Y-axis rotated Oriented Bounding Box (OBB) for moving vehicles.
    Transforms the ray into the vehicle's local frame, runs exact slab AABB intersection,
    and maps the hit point back into world coordinates.
    """
    cos_y = math.cos(-yaw)
    sin_y = math.sin(-yaw)

    def to_local(p: Vec3) -> Vec3:
        rx = p.x - center.x
        ry = p.y - center.y
        rz = p.z - center.z
        return Vec3(
            x=rx * cos_y - rz * sin_y,
            y=ry,
            z=rx * sin_y + rz * cos_y,
        )

    local_o = to_local(origin)
    local_t = to_local(target)
    half_w = width / 2.0
    half_d = depth / 2.0
    bmin = Vec3(x=-half_w, y=0.0, z=-half_d)
    bmax = Vec3(x=half_w, y=height, z=half_d)

    hit = ray_aabb_intersect(local_o, local_t, bmin, bmax)
    if hit is None:
        return None

    dist_m, local_pt = hit
    # Rotate back to world space
    cos_inv = math.cos(yaw)
    sin_inv = math.sin(yaw)
    world_pt = Vec3(
        x=round(center.x + local_pt.x * cos_inv - local_pt.z * sin_inv, 3),
        y=round(center.y + local_pt.y, 3),
        z=round(center.z + local_pt.x * sin_inv + local_pt.z * cos_inv, 3),
    )
    return dist_m, world_pt


def obstacle_aabb(obs: Obstacle) -> tuple[Vec3, Vec3]:
    hw = obs.size.width / 2.0
    hd = obs.size.depth / 2.0
    return (
        Vec3(x=obs.center.x - hw, y=obs.base_y, z=obs.center.z - hd),
        Vec3(x=obs.center.x + hw, y=obs.base_y + obs.size.height, z=obs.center.z + hd),
    )


def inside_polygon(x, z, points, pad=0):
    inside = False
    for a, b in zip(points, points[1:] + points[:1]):
        dx, dz = b.x-a.x, b.z-a.z
        if pad:
            u = max(0, min(1, ((x-a.x)*dx+(z-a.z)*dz)/max(1e-12, dx*dx+dz*dz)))
            if math.hypot(x-a.x-u*dx, z-a.z-u*dz) <= pad:
                return True
        if (a.z > z) != (b.z > z) and x < a.x + dx*(z-a.z)/dz:
            inside = not inside
    return inside


def ray_prism(origin: Vec3, target: Vec3, obs: Obstacle):
    dx, dy, dz = target.x-origin.x, target.y-origin.y, target.z-origin.z
    points = obs.footprint
    bottom, top = obs.base_y, obs.base_y+obs.size.height
    best = 1.
    for a, b in zip(points, points[1:] + points[:1]):
        ex, ez = b.x-a.x, b.z-a.z
        det = dx*ez-dz*ex
        if abs(det) < 1e-9:
            continue
        x, z = a.x-origin.x, a.z-origin.z
        t, u = (x*ez-z*ex)/det, (x*dz-z*dx)/det
        if .001 <= t <= .999 and 0 <= u <= 1 and bottom <= origin.y+t*dy <= top:
            best = min(best, t)
    if abs(dy) > 1e-9:
        for y in (bottom, top):
            t = (y-origin.y)/dy
            if .001 <= t <= .999 and inside_polygon(origin.x+t*dx, origin.z+t*dz, points):
                best = min(t, best)
    if best < 1:
        return round(best*math.hypot(dx, dy, dz), 3), Vec3(
            x=origin.x+best*dx, y=origin.y+best*dy, z=origin.z+best*dz)
    return None


def cast_sightline_at_t(
    origin: Vec3,
    target: Vec3,
    obstacles: list[Obstacle],
    dynamic_occluders: list[DynamicOccluder],
    t_sec: float,
) -> dict:
    """
    Cast a 3D optical ray from `origin` to `target` at timestamp `t_sec`.
    Checks all static obstacles and interpolated dynamic occluders and returns the closest hit
    (plus minimum vertical clearance over obstacles the ray passes above).
    """
    closest_hit: Optional[dict] = None
    min_clearance: Optional[float] = None

    # 1. Static obstacles
    for obs in obstacles:
        if not obs.blocks_sight:
            continue
        bmin, bmax = obstacle_aabb(obs)
        res = ray_prism(origin, target, obs) if obs.footprint else ray_aabb_intersect(origin, target, bmin, bmax)
        if res is not None:
            dist_m, hit_pt = res
            if closest_hit is None or dist_m < closest_hit["hit_distance_m"]:
                closest_hit = {
                    "status": "BLOCKED_STATIC",
                    "hit_distance_m": dist_m,
                    "hit_point": hit_pt,
                    "occluder_id": obs.id,
                    "occluder_name": obs.name,
                    "occluder_kind": obs.kind,
                    "occluder_height_m": obs.size.height,
                    "clearance_margin_m": round(hit_pt.y - bmax.y, 2),
                }
        else:
            # Check if the 2D XZ projection crosses the obstacle so we can compute exact vertical clearance!
            flat_o = Vec3(x=origin.x, y=bmin.y + 0.05, z=origin.z)
            flat_t = Vec3(x=target.x, y=bmin.y + 0.05, z=target.z)
            flat_res = ray_prism(flat_o, flat_t, obs) if obs.footprint else ray_aabb_intersect(flat_o, flat_t, bmin, bmax)
            if flat_res is not None:
                flat_dist, _ = flat_res
                total_xz = math.hypot(target.x - origin.x, target.z - origin.z)
                if total_xz > 1e-6:
                    frac = min(max(flat_dist / total_xz, 0.0), 1.0)
                    ray_y_above = origin.y + frac * (target.y - origin.y)
                    clearance = round(ray_y_above - bmax.y, 2)
                    if clearance > 0 and (min_clearance is None or clearance < min_clearance):
                        min_clearance = clearance

    # 2. Dynamic moving occluders (e.g., passing box truck)
    for dyn in dynamic_occluders:
        kf = interpolate_keyframes(dyn.keyframes, t_sec)
        if kf is None:
            continue
        res = ray_oriented_box_intersect(
            origin=origin,
            target=target,
            center=Vec3(x=kf.x, y=kf.y, z=kf.z),
            width=dyn.size.width,
            height=dyn.size.height,
            depth=dyn.size.depth,
            yaw=kf.yaw,
        )
        if res is not None:
            dist_m, hit_pt = res
            if closest_hit is None or dist_m < closest_hit["hit_distance_m"]:
                closest_hit = {
                    "status": "BLOCKED_DYNAMIC",
                    "hit_distance_m": dist_m,
                    "hit_point": hit_pt,
                    "occluder_id": dyn.id,
                    "occluder_name": dyn.name,
                    "occluder_kind": dyn.kind,
                    "occluder_height_m": dyn.size.height,
                    "clearance_margin_m": round(hit_pt.y - (kf.y + dyn.size.height), 2),
                }

    if closest_hit is not None:
        return closest_hit

    return {
        "status": "CLEAR",
        "hit_distance_m": None,
        "hit_point": None,
        "occluder_id": None,
        "occluder_name": None,
        "occluder_kind": None,
        "occluder_height_m": None,
        "clearance_margin_m": min_clearance,
    }


def evaluate_observation_claim(
    case: ForensicCase,
    claim: Claim,
    t_override: Optional[float] = None,
) -> Optional[RayHitProof]:
    """Evaluate a witness observation claim via exact 3D optical raycasting across its time window."""
    if claim.claim_type != "observation":
        return None

    lm_map = {lm.id: lm for lm in case.landmarks}
    actor_map = {a.id: a for a in case.actors}

    obs_lm = lm_map.get(claim.observer_landmark_id or "")
    tgt_lm = lm_map.get(claim.landmark_id)
    tgt_actor = actor_map.get(claim.actor_id)

    if tgt_lm is None or (obs_lm is None and not claim.camera and not claim.observer_pos_override):
        return None

    viewpoint = obs_lm.name if obs_lm and not (claim.camera or claim.observer_pos_override) else claim.source_name
    if claim.camera:
        origin = claim.camera.position
    elif claim.observer_pos_override is not None:
        origin = Vec3(
            x=claim.observer_pos_override.x,
            y=claim.observer_pos_override.y,
            z=claim.observer_pos_override.z,
        )
    else:
        origin = Vec3(
            x=obs_lm.position.x,
            y=obs_lm.position.y + obs_lm.eye_height,
            z=obs_lm.position.z,
        )

    target_height = (tgt_actor.height * 0.65) if tgt_actor else 1.2
    if claim.target_pos_override is not None:
        target = Vec3(
            x=claim.target_pos_override.x,
            y=claim.target_pos_override.y,
            z=claim.target_pos_override.z,
        )
    else:
        target = Vec3(
            x=tgt_lm.position.x,
            y=tgt_lm.position.y + target_height,
            z=tgt_lm.position.z,
        )

    t_eval = claim.t_center_sec if t_override is None else t_override
    ray_len = round(
        math.sqrt(
            (target.x - origin.x) ** 2
            + (target.y - origin.y) ** 2
            + (target.z - origin.z) ** 2
        ),
        2,
    )

    primary = cast_sightline_at_t(origin, target, case.obstacles, case.dynamic_occluders, t_eval)

    # Scan across [t_center - uncertainty, t_center + uncertainty] at 1-second resolution
    # including both endpoints, without sampling outside the window.
    t_lo = max(case.epoch_start_sec, claim.t_center_sec - claim.uncertainty_sec)
    t_hi = min(case.epoch_start_sec + case.duration_sec, claim.t_center_sec + claim.uncertainty_sec)
    steps = max(0, math.ceil(t_hi - t_lo))
    spacing = (t_hi - t_lo) / steps if steps else 0
    clear_count = 0
    blocked_intervals: list[BlockedInterval] = []
    active_block: Optional[dict] = None

    for i in range(steps + 1):
        ts = t_lo + i * spacing
        sample = cast_sightline_at_t(origin, target, case.obstacles, case.dynamic_occluders, ts)
        if sample["status"] == "CLEAR":
            clear_count += 1
            if active_block is not None:
                blocked_intervals.append(
                    BlockedInterval(
                        t_start=active_block["t_start"],
                        t_end=ts - spacing,
                        occluder_id=active_block["occluder_id"],
                        occluder_name=active_block["occluder_name"],
                        occluder_kind=active_block["occluder_kind"],
                    )
                )
                active_block = None
        else:
            if active_block is None:
                active_block = {
                    "t_start": ts,
                    "occluder_id": sample["occluder_id"],
                    "occluder_name": sample["occluder_name"],
                    "occluder_kind": sample["occluder_kind"],
                }
            elif active_block["occluder_id"] != sample["occluder_id"]:
                blocked_intervals.append(
                    BlockedInterval(
                        t_start=active_block["t_start"],
                        t_end=ts - spacing,
                        occluder_id=active_block["occluder_id"],
                        occluder_name=active_block["occluder_name"],
                        occluder_kind=active_block["occluder_kind"],
                    )
                )
                active_block = {
                    "t_start": ts,
                    "occluder_id": sample["occluder_id"],
                    "occluder_name": sample["occluder_name"],
                    "occluder_kind": sample["occluder_kind"],
                }

    if active_block is not None:
        blocked_intervals.append(
            BlockedInterval(
                t_start=active_block["t_start"],
                t_end=t_hi,
                occluder_id=active_block["occluder_id"],
                occluder_name=active_block["occluder_name"],
                occluder_kind=active_block["occluder_kind"],
            )
        )

    window_clear_ratio = round(clear_count / (steps + 1), 3)

    target_actor_name = tgt_actor.name if tgt_actor else claim.actor_id
    if primary["status"] == "BLOCKED_STATIC":
        explanation = (
            f"From {viewpoint} (eye Y={origin.y:.2f}m) "
            f"to {target_actor_name} at {tgt_lm.name} ({ray_len:.1f}m away), 3D ray hits "
            f"{primary['occluder_name']} ({primary['occluder_height_m']:.1f}m tall) at {primary['hit_distance_m']:.1f}m "
            f"({abs(primary['clearance_margin_m'] or 0.0):.2f}m below roofline)."
        )
    elif primary["status"] == "BLOCKED_DYNAMIC":
        explanation = (
            f"At T+{t_eval:.0f}s, "
            f"{primary['occluder_name']} ({primary['occluder_height_m']:.1f}m tall) passes directly across "
            f"the sightline at {primary['hit_distance_m']:.1f}m from {viewpoint}, blocking view of "
            f"{target_actor_name} at {tgt_lm.name}."
        )
    else:
        clr = (
            f" (clears intervening obstacle by +{primary['clearance_margin_m']:.2f}m)"
            if primary["clearance_margin_m"] is not None
            else ""
        )
        explanation = (
            f"Unobstructed {ray_len:.1f}m optical corridor from "
            f"{viewpoint} (eye Y={origin.y:.2f}m) to {target_actor_name} at {tgt_lm.name}{clr}."
        )

    plausible = in_frame = True
    measurement = ""
    nearest_clear = None
    if claim.camera:
        camera = claim.camera
        yaw, pitch = math.radians(camera.yaw), math.radians(camera.pitch)
        dx, dy, dz = target.x-origin.x, target.y-origin.y, target.z-origin.z
        distance = math.hypot(dx, dy, dz)
        projection = ((dx*math.sin(yaw)-dz*math.cos(yaw))*math.cos(pitch)+dy*math.sin(pitch))
        in_frame = distance <= camera.range_m and projection >= distance*math.cos(math.radians(camera.fov/2))
        plausible = in_frame
        measurement = ("Out of view" if not in_frame else
                       "In frame" if primary["status"] == "CLEAR" else "Occluded")
        measurement += f" · {camera.fov:g}° cone · {camera.range_m:g} m range. "
    if claim.check in ("plate", "face"):
        height = 0.075 if claim.check == "plate" else 0.20
        angle = 120 * math.degrees(math.atan2(height/2, ray_len))
        threshold = (5 if claim.check == "plate" else 20) * (2 if claim.night else 1)
        plausible &= angle >= threshold
        measurement += f"{claim.check.title()} · {angle:.2f} arcmin at {ray_len} m. Assumed {'night' if claim.night else 'day'} minimum {threshold} arcmin for {height} m detail."
    if claim.check == "sound":
        walls = sum(cast_sightline_at_t(origin, target, [o], [], t_eval)["status"] != "CLEAR"
                    for o in case.obstacles)
        level = claim.source_db - 20*math.log10(max(1, ray_len)) - walls*claim.loss_per_wall_db
        plausible = level >= claim.ambient_db
        measurement = (f"Sound delay {ray_len / 343:.3f} s · {level:.1f} dB vs {claim.ambient_db:g} dB ambient. "
                       f"{claim.source_db:g} dB at 1 m, {walls} barrier(s) × {claim.loss_per_wall_db:g} dB.")
    elif primary["status"] == "BLOCKED_DYNAMIC" and plausible and cast_sightline_at_t(
            origin, target, case.obstacles, [], t_eval)["status"] == "CLEAR":
        # Fixed obstacles never move, so only the vehicles need checking over time.
        # Search the whole claimed window, and at least 30 s either side.
        reach = math.ceil(max(30.0, claim.uncertainty_sec) * 10)
        for tenth in range(1, reach + 1):
            for ts in (t_eval - tenth/10, t_eval + tenth/10):
                if 0 <= ts <= case.duration_sec and cast_sightline_at_t(
                        origin, target, [], case.dynamic_occluders, ts)["status"] == "CLEAR":
                    nearest_clear = ts
                    break
            if nearest_clear is not None:
                break

    return RayHitProof(
        in_frame=in_frame, plausible=plausible, measurement=measurement, nearest_clear=nearest_clear,
        claim_id=claim.id,
        source_name=claim.source_name,
        observer_landmark_name=viewpoint,
        target_actor_name=target_actor_name,
        target_landmark_name=tgt_lm.name,
        t_eval_sec=t_eval,
        origin=origin,
        target=target,
        ray_length_m=ray_len,
        status=primary["status"],
        hit_point=primary["hit_point"],
        hit_distance_m=primary["hit_distance_m"],
        occluder_id=primary["occluder_id"],
        occluder_name=primary["occluder_name"],
        occluder_kind=primary["occluder_kind"],
        occluder_height_m=primary["occluder_height_m"],
        clearance_margin_m=primary["clearance_margin_m"],
        window_clear_ratio=window_clear_ratio,
        blocked_intervals=blocked_intervals,
        verbatim_quote=claim.verbatim_quote,
        explanation=explanation,
    )


def _point_inside_blocking_obstacle(x: float, z: float, obstacles: list[Obstacle], pad: float = 0.4) -> bool:
    for obs in obstacles:
        if not obs.blocks_movement:
            continue
        hw = obs.size.width / 2.0 + pad
        hd = obs.size.depth / 2.0 + pad
        if (obs.center.x - hw) <= x <= (obs.center.x + hw) and (obs.center.z - hd) <= z <= (obs.center.z + hd):
            if not obs.footprint or inside_polygon(x,z,obs.footprint,pad):
                return True
    return False


def _navigation(case: ForensicCase, start: Vec2, goal: Vec2):
    b = case.bounds
    step = max(b.grid_step, 1.0)
    cols = int(round((b.max_x - b.min_x) / step)) + 1
    rows = int(round((b.max_z - b.min_z) / step)) + 1

    def world_to_cell(p: Vec2) -> tuple[int, int]:
        cx = int(round((p.x - b.min_x) / step))
        cz = int(round((p.z - b.min_z) / step))
        return max(0, min(cols - 1, cx)), max(0, min(rows - 1, cz))

    def cell_to_world(cx: int, cz: int) -> Vec2:
        return Vec2(x=b.min_x + cx * step, z=b.min_z + cz * step)

    # Build walkability grid
    blocked = [[False] * rows for _ in range(cols)]
    for cx in range(cols):
        wx = b.min_x + cx * step
        for cz in range(rows):
            wz = b.min_z + cz * step
            if _point_inside_blocking_obstacle(wx, wz, case.obstacles, pad=0.35):
                blocked[cx][cz] = True

    def nearest_free(cell: tuple[int, int]) -> tuple[int, int]:
        cx0, cz0 = cell
        if not blocked[cx0][cz0]:
            return cell
        for r in range(1, 8):
            for dx in range(-r, r + 1):
                for dz in range(-r, r + 1):
                    nx, nz = cx0 + dx, cz0 + dz
                    if 0 <= nx < cols and 0 <= nz < rows and not blocked[nx][nz]:
                        return nx, nz
        return cell

    s_cell = nearest_free(world_to_cell(start))
    g_cell = nearest_free(world_to_cell(goal))

    # 8-connected A* with no corner-cutting across blocked diagonals
    neighbors = [
        (1, 0, step),
        (-1, 0, step),
        (0, 1, step),
        (0, -1, step),
        (1, 1, step * math.sqrt(2.0)),
        (1, -1, step * math.sqrt(2.0)),
        (-1, 1, step * math.sqrt(2.0)),
        (-1, -1, step * math.sqrt(2.0)),
    ]

    return s_cell, g_cell, blocked, neighbors, cols, rows, step, cell_to_world


def reach_field(case: ForensicCase, a, b):
    """Two distance transforms on the A* grid. Subtract the same landmark radii."""
    start, end, mask, steps, w, h, _, point = _navigation(case, a.position, b.position)

    def distances(source, radius):
        heap = [(-radius, *source)]
        best = {source: -radius}
        while heap:
            dist, x, z = heapq.heappop(heap)
            if dist > best[x, z]:
                continue
            for dx, dz, cost in steps:
                i, j = x+dx, z+dz
                if not (0 <= i < w and 0 <= j < h) or mask[i][j] or mask[i][z] or mask[x][j]:
                    continue
                if dist + cost < best.get((i, j), math.inf):
                    best[i, j] = dist + cost
                    heapq.heappush(heap, (dist+cost, i, j))
        return best

    da, db = distances(start, a.radius), distances(end, b.radius)
    result = []
    for cell in sorted(da.keys() | db.keys()):
        p = point(*cell)
        result.append((p.x, p.z, round(da.get(cell, 1e9), 3), round(db.get(cell, 1e9), 3)))
    return result


def compute_navigable_shortest_path(
    case: ForensicCase,
    start: Vec2,
    goal: Vec2,
) -> tuple[float, list[Vec2]]:
    """
    Compute the real obstacle-avoiding navigable shortest path around all solid buildings/walls
    using 8-connected A* on the canonical scene grid + string-pulling line-of-sight smoothing.
    Returns (path_length_meters, smoothed_waypoints).
    """
    s_cell, g_cell, blocked, neighbors, cols, rows, step, cell_to_world = _navigation(case, start, goal)
    if s_cell == g_cell:
        dist = round(math.hypot(goal.x - start.x, goal.z - start.z), 2)
        return dist, [start, goal]

    def h(c: tuple[int, int]) -> float:
        return math.hypot(c[0] - g_cell[0], c[1] - g_cell[1]) * step

    open_heap: list[tuple[float, float, tuple[int, int]]] = [(h(s_cell), 0.0, s_cell)]
    g_score: dict[tuple[int, int], float] = {s_cell: 0.0}
    came_from: dict[tuple[int, int], tuple[int, int]] = {}

    found = False
    while open_heap:
        _, cur_g, cur = heapq.heappop(open_heap)
        if cur == g_cell:
            found = True
            break
        if cur_g > g_score.get(cur, float("inf")) + 1e-6:
            continue
        cx, cz = cur
        for dx, dz, cost in neighbors:
            nx, nz = cx + dx, cz + dz
            if not (0 <= nx < cols and 0 <= nz < rows):
                continue
            if blocked[nx][nz]:
                continue
            # Prevent diagonal corner cutting through obstacle corners
            if dx != 0 and dz != 0:
                if blocked[cx + dx][cz] or blocked[cx][cz + dz]:
                    continue
            ng = cur_g + cost
            if ng < g_score.get((nx, nz), float("inf")):
                g_score[(nx, nz)] = ng
                came_from[(nx, nz)] = cur
                heapq.heappush(open_heap, (ng + h((nx, nz)), ng, (nx, nz)))

    if not found:
        # Unreachable (completely walled off): return huge barrier distance
        return 9999.0, [start, goal]

    raw_cells: list[tuple[int, int]] = []
    node = g_cell
    while node != s_cell:
        raw_cells.append(node)
        node = came_from[node]
    raw_cells.append(s_cell)
    raw_cells.reverse()

    waypoints: list[Vec2] = [start] + [cell_to_world(c[0], c[1]) for c in raw_cells[1:-1]] + [goal]

    # String-pull smoothing: collapse redundant collinear / obstacle-free segments
    def segment_clear(a: Vec2, b_pt: Vec2) -> bool:
        oa = Vec3(x=a.x, y=0.5, z=a.z)
        ob = Vec3(x=b_pt.x, y=0.5, z=b_pt.z)
        for obs in case.obstacles:
            if not obs.blocks_movement:
                continue
            bmin, bmax = obstacle_aabb(obs)
            if obs.footprint:
                if ray_prism(oa, ob, obs):
                    return False
                continue
            # Slight padding for human shoulder clearance
            bmin_pad = Vec3(x=bmin.x - 0.3, y=bmin.y - 1.0, z=bmin.z - 0.3)
            bmax_pad = Vec3(x=bmax.x + 0.3, y=bmax.y + 1.0, z=bmax.z + 0.3)
            if ray_aabb_intersect(oa, ob, bmin_pad, bmax_pad) is not None:
                return False
        return True

    smoothed: list[Vec2] = [waypoints[0]]
    idx = 0
    while idx < len(waypoints) - 1:
        furthest = idx + 1
        for probe in range(len(waypoints) - 1, idx, -1):
            if segment_clear(waypoints[idx], waypoints[probe]):
                furthest = probe
                break
        smoothed.append(waypoints[furthest])
        idx = furthest

    total_len = 0.0
    for i in range(len(smoothed) - 1):
        total_len += math.hypot(smoothed[i + 1].x - smoothed[i].x, smoothed[i + 1].z - smoothed[i].z)

    return round(total_len, 2), [Vec2(x=round(p.x, 2), z=round(p.z, 2)) for p in smoothed]
