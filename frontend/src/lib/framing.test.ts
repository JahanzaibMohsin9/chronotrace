import { describe, expect, it } from "vitest";
import { scenes } from "./__fixtures__";
import { focusBounds } from "./framing";

const span = (b: { min_x: number; max_x: number; min_z: number; max_z: number }) =>
  Math.max(b.max_x - b.min_x, b.max_z - b.min_z);

describe("focusBounds", () => {
  it("frames built-in scenes by their authored bounds", () => {
    for (const { case: c } of scenes.filter((s) => !s.case.attribution))
      expect(focusBounds(c)).toBe(c.bounds);
  });

  it("tightens imported map scenes around their content", () => {
    const mapped = scenes.filter((s) => s.case.attribution);
    expect(mapped.length).toBeGreaterThan(0);
    for (const { case: c } of mapped) {
      const f = focusBounds(c);
      expect(span(f)).toBeLessThanOrEqual(span(c.bounds));
      // Stays inside the map and keeps every building in frame.
      expect(f.min_x).toBeGreaterThanOrEqual(c.bounds.min_x);
      expect(f.max_z).toBeLessThanOrEqual(c.bounds.max_z);
      for (const o of c.obstacles) {
        expect(o.center.x).toBeGreaterThanOrEqual(f.min_x);
        expect(o.center.x).toBeLessThanOrEqual(f.max_x);
        expect(o.center.z).toBeGreaterThanOrEqual(f.min_z);
        expect(o.center.z).toBeLessThanOrEqual(f.max_z);
      }
      expect(f.grid_step).toBe(c.bounds.grid_step);
    }
  });

  it("keeps a minimum span for tiny scenes and caches per case", () => {
    const c = structuredClone(scenes.find((s) => s.case.attribution)!.case);
    c.obstacles = [];
    c.actors = [];
    c.landmarks = [c.landmarks[0]];
    const f = focusBounds(c);
    expect(f.max_x - f.min_x).toBeGreaterThanOrEqual(40 - 1e-9);
    expect(focusBounds(c)).toBe(f);
  });
});
