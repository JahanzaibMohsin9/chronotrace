import type { ForensicCase, SceneBounds } from "./types";

const PAD_M = 12;
const MIN_SPAN_M = 40;
const cache = new WeakMap<ForensicCase, SceneBounds>();

/**
 * Bounds the orbit camera and Director should frame.
 *
 * Built-in scenes are authored to fill their bounds, so they are framed as is.
 * Imported map scenes cover a wide square around the address, while buildings,
 * landmarks and actors sit near the middle, so those are framed by their content.
 */
export function focusBounds(c: ForensicCase): SceneBounds {
  let f = cache.get(c);
  if (!f) cache.set(c, (f = compute(c)));
  return f;
}

function compute(c: ForensicCase): SceneBounds {
  const b = c.bounds;
  if (!c.attribution) return b;
  const xs: number[] = [],
    zs: number[] = [];
  for (const o of c.obstacles) {
    xs.push(o.center.x - o.size.width / 2, o.center.x + o.size.width / 2);
    zs.push(o.center.z - o.size.depth / 2, o.center.z + o.size.depth / 2);
  }
  for (const l of c.landmarks) {
    xs.push(l.position.x);
    zs.push(l.position.z);
  }
  for (const a of c.actors)
    for (const k of a.keyframes) {
      xs.push(k.x);
      zs.push(k.z);
    }
  if (!xs.length) return b;
  const fit = (lo: number, hi: number, min: number, max: number) => {
    const mid = (lo + hi) / 2,
      half = Math.max((hi - lo) / 2 + PAD_M, MIN_SPAN_M / 2);
    return [Math.max(min, mid - half), Math.min(max, mid + half)];
  };
  const [min_x, max_x] = fit(
    Math.min(...xs),
    Math.max(...xs),
    b.min_x,
    b.max_x,
  );
  const [min_z, max_z] = fit(
    Math.min(...zs),
    Math.max(...zs),
    b.min_z,
    b.max_z,
  );
  return { ...b, min_x, max_x, min_z, max_z };
}
