import { describe, expect, it } from "vitest";
import { scenes } from "./__fixtures__";
import { castSightlineLiveClient, interpolateKeyframes } from "./raycastClient";

// The browser raycaster animates sightlines while the timeline scrubs. It must
// agree with backend/app/geometry.py, which produces the proofs.
describe("client raycaster matches the backend", () => {
  for (const scene of scenes) {
    const c = scene.case;
    it(`${c.id}: ${scene.rays.length} seeded rays`, () => {
      for (const ray of scene.rays) {
        const hit = castSightlineLiveClient(
          ray.origin,
          ray.target,
          c.obstacles,
          c.dynamic_occluders,
          ray.t,
        );
        expect(hit.status, JSON.stringify(ray)).toBe(ray.status);
        expect(hit.occluderName).toBe(ray.occluder_name);
        if (ray.hit_distance_m === null) expect(hit.hitDistanceM).toBeNull();
        else expect(hit.hitDistanceM).toBeCloseTo(ray.hit_distance_m, 2);
      }
    });

    it(`${c.id}: static hits in the solver's proofs`, () => {
      for (const p of scene.proofs) {
        if (p.measurement.startsWith("Sound delay")) continue;
        // Fixed geometry only: moving occluders are judged over a time window.
        const hit = castSightlineLiveClient(
          p.origin,
          p.target,
          c.obstacles,
          [],
          p.t_eval_sec,
        );
        if (p.status === "BLOCKED_STATIC") {
          expect(hit.status).toBe("BLOCKED_STATIC");
          expect(hit.occluderName).toBe(p.occluder_name);
          expect(hit.hitDistanceM).toBeCloseTo(p.hit_distance_m!, 2);
        } else {
          expect(hit.status).toBe("CLEAR");
        }
      }
    });
  }

  it("covers clear, static and moving hits", () => {
    const statuses = new Set(scenes.flatMap((s) => s.rays.map((r) => r.status)));
    expect([...statuses].sort()).toEqual([
      "BLOCKED_DYNAMIC",
      "BLOCKED_STATIC",
      "CLEAR",
    ]);
  });
});

describe("interpolateKeyframes", () => {
  const frames = [
    { t: 10, x: 0, y: 0, z: 0, yaw: 0 },
    { t: 0, x: -10, y: 0, z: 4, yaw: 1 },
    { t: 20, x: 10, y: 2, z: 0, yaw: 0 },
  ];

  it("sorts frames and interpolates linearly", () => {
    expect(interpolateKeyframes(frames, 5)).toMatchObject({ x: -5, z: 2, yaw: 0.5 });
    expect(interpolateKeyframes(frames, 15)).toMatchObject({ x: 5, y: 1 });
  });

  it("clamps outside the recorded range", () => {
    expect(interpolateKeyframes(frames, -3)).toMatchObject({ x: -10 });
    expect(interpolateKeyframes(frames, 99)).toMatchObject({ x: 10 });
  });

  it("returns null without frames", () => {
    expect(interpolateKeyframes([], 1)).toBeNull();
  });
});
