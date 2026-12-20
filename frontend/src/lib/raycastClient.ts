import type { DynamicOccluder, MotionKeyframe, Obstacle, Vec3 } from "./types";

/**
 * Exact client-side mirror of backend/app/geometry.py so Three.js can animate
 * live 60fps dynamic ray-truck intersections while scrubbing the timeline!
 */
export function interpolateKeyframes(
  keyframes: MotionKeyframe[],
  t: number,
): MotionKeyframe | null {
  if (!keyframes || keyframes.length === 0) return null;
  const ordered = [...keyframes].sort((a, b) => a.t - b.t);
  if (t <= ordered[0].t) return ordered[0];
  if (t >= ordered[ordered.length - 1].t) return ordered[ordered.length - 1];
  for (let i = 0; i < ordered.length - 1; i++) {
    const k0 = ordered[i];
    const k1 = ordered[i + 1];
    if (k0.t <= t && t <= k1.t) {
      const dt = Math.max(k1.t - k0.t, 1e-9);
      const a = (t - k0.t) / dt;
      return {
        t,
        x: k0.x + a * (k1.x - k0.x),
        y: k0.y + a * (k1.y - k0.y),
        z: k0.z + a * (k1.z - k0.z),
        yaw: k0.yaw + a * (k1.yaw - k0.yaw),
      };
    }
  }
  return ordered[ordered.length - 1];
}

function rayAABBIntersect(
  origin: Vec3,
  target: Vec3,
  bmin: Vec3,
  bmax: Vec3,
): { dist: number; point: Vec3 } | null {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 1e-6) return null;

  let tMin = 0.0;
  let tMax = 1.0;

  const axes: [number, number, number, number][] = [
    [origin.x, dx, bmin.x, bmax.x],
    [origin.y, dy, bmin.y, bmax.y],
    [origin.z, dz, bmin.z, bmax.z],
  ];

  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
    } else {
      const inv = 1.0 / d;
      let t1 = (lo - o) * inv;
      let t2 = (hi - o) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }

  const tHit = tMin >= 1e-3 ? tMin : tMax;
  if (tHit < 1e-3 || tHit > 1.0 - 1e-3) return null;

  return {
    dist: tHit * segLen,
    point: {
      x: origin.x + tHit * dx,
      y: origin.y + tHit * dy,
      z: origin.z + tHit * dz,
    },
  };
}

function rayOBBIntersect(
  origin: Vec3,
  target: Vec3,
  center: Vec3,
  width: number,
  height: number,
  depth: number,
  yaw: number,
): { dist: number; point: Vec3 } | null {
  const cosY = Math.cos(-yaw);
  const sinY = Math.sin(-yaw);

  const toLocal = (p: Vec3): Vec3 => {
    const rx = p.x - center.x;
    const ry = p.y - center.y;
    const rz = p.z - center.z;
    return {
      x: rx * cosY - rz * sinY,
      y: ry,
      z: rx * sinY + rz * cosY,
    };
  };

  const hit = rayAABBIntersect(
    toLocal(origin),
    toLocal(target),
    { x: -width / 2, y: 0, z: -depth / 2 },
    { x: width / 2, y: height, z: depth / 2 },
  );
  if (!hit) return null;

  const cosInv = Math.cos(yaw);
  const sinInv = Math.sin(yaw);
  return {
    dist: hit.dist,
    point: {
      x: center.x + hit.point.x * cosInv - hit.point.z * sinInv,
      y: center.y + hit.point.y,
      z: center.z + hit.point.x * sinInv + hit.point.z * cosInv,
    },
  };
}

function prism(origin: Vec3, target: Vec3, obs: Obstacle) {
  const points = obs.footprint!;
  const dx = target.x - origin.x,
    dy = target.y - origin.y,
    dz = target.z - origin.z;
  let best = 1;
  const bottom = obs.base_y,
    top = bottom + obs.size.height;
  for (const y of [bottom, top]) {
    if (Math.abs(dy) < 1e-9) break;
    const t = (y - origin.y) / dy,
      x = origin.x + t * dx,
      z = origin.z + t * dz;
    if (t < 0.001 || t > 0.999) continue;
    let inside = false;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      if (
        a.z > z !== b.z > z &&
        x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)
      )
        inside = !inside;
    });
    if (inside) best = Math.min(best, t);
  }
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length],
      ex = b.x - a.x,
      ez = b.z - a.z,
      det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) return;
    const x = a.x - origin.x,
      z = a.z - origin.z,
      t = (x * ez - z * ex) / det,
      u = (x * dz - z * dx) / det;
    if (
      t >= 0.001 &&
      t <= 0.999 &&
      u >= 0 &&
      u <= 1 &&
      origin.y + t * dy >= bottom &&
      origin.y + t * dy <= top
    )
      best = Math.min(best, t);
  });
  return best === 1
    ? null
    : {
        dist: best * Math.hypot(dx, dy, dz),
        point: {
          x: origin.x + best * dx,
          y: origin.y + best * dy,
          z: origin.z + best * dz,
        },
      };
}

export interface LiveRayResult {
  status: "CLEAR" | "BLOCKED_STATIC" | "BLOCKED_DYNAMIC";
  hitPoint: Vec3 | null;
  hitDistanceM: number | null;
  occluderName: string | null;
}

// The backend rounds hit distances to the millimetre before comparing them, so
// where two buildings share a wall both sides name the first one in the list.
const mm = (v: number) => Math.round(v * 1000) / 1000;

export function castSightlineLiveClient(
  origin: Vec3,
  target: Vec3,
  obstacles: Obstacle[],
  dynamicOccluders: DynamicOccluder[],
  tSec: number,
): LiveRayResult {
  let best: LiveRayResult = {
    status: "CLEAR",
    hitPoint: null,
    hitDistanceM: null,
    occluderName: null,
  };

  for (const obs of obstacles) {
    if (!obs.blocks_sight) continue;
    const hw = obs.size.width / 2;
    const hd = obs.size.depth / 2;
    const hit = obs.footprint?.length
      ? prism(origin, target, obs)
      : rayAABBIntersect(
          origin,
          target,
          { x: obs.center.x - hw, y: obs.base_y, z: obs.center.z - hd },
          {
            x: obs.center.x + hw,
            y: obs.base_y + obs.size.height,
            z: obs.center.z + hd,
          },
        );
    const dist = hit && mm(hit.dist);
    if (hit && (best.hitDistanceM === null || dist! < best.hitDistanceM)) {
      best = {
        status: "BLOCKED_STATIC",
        hitPoint: hit.point,
        hitDistanceM: dist,
        occluderName: obs.name,
      };
    }
  }

  for (const dyn of dynamicOccluders) {
    const kf = interpolateKeyframes(dyn.keyframes, tSec);
    if (!kf) continue;
    const hit = rayOBBIntersect(
      origin,
      target,
      { x: kf.x, y: kf.y, z: kf.z },
      dyn.size.width,
      dyn.size.height,
      dyn.size.depth,
      kf.yaw,
    );
    const dist = hit && mm(hit.dist);
    if (hit && (best.hitDistanceM === null || dist! < best.hitDistanceM)) {
      best = {
        status: "BLOCKED_DYNAMIC",
        hitPoint: hit.point,
        hitDistanceM: dist,
        occluderName: dyn.name,
      };
    }
  }

  return best;
}
