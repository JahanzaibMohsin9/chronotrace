import { describe, expect, it } from "vitest";
import { flagship, flagshipReport } from "@/lib/__fixtures__";
import { briefing } from "./Briefing";

// The Director tour is a 35-second script built from the solver's own results.
describe("Director briefing", () => {
  const at = (t: number) => briefing(flagship, flagshipReport, t);

  it("runs four acts over 35 seconds", () => {
    expect([0, 6.9, 7, 13.9, 14, 25.9, 26, 34.9].map((t) => at(t).act)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4,
    ]);
  });

  it("opens on the case with its claim count", () => {
    const s = at(1);
    expect(s.headline).toBe(flagship.title);
    expect(s.math).toContain(`${flagshipReport.total_claims_evaluated} active claims`);
    expect(s.focus).toBeUndefined();
  });

  it("shows a statically blocked witness through their own eyes in act 2", () => {
    const s = at(10);
    const proof = flagshipReport.optical_proofs.find((p) => p.claim_id === s.focus)!;
    expect(proof.status).toBe("BLOCKED_STATIC");
    expect(s.headline).toBe(`${proof.source_name} · Witness eye`);
    expect(s.narration).toContain(`${proof.hit_distance_m} metres`);
    expect(s.xray).toBe(true);
    expect(at(8).xray).toBe(false);
  });

  it("follows the moving obstruction in act 3", () => {
    const s = at(20);
    const proof = flagshipReport.optical_proofs.find((p) => p.claim_id === s.focus)!;
    expect(proof.status).toBe("BLOCKED_DYNAMIC");
    expect(s.headline).toContain("Moving obstruction");
  });

  it("ends on the Z3 verdict and the travel conflict", () => {
    const s = at(30);
    expect(s.headline).toMatch(/^Z3 UNSAT · Review /);
    for (const id of flagshipReport.maxsat.minimal_correction_set)
      expect(s.headline).toContain(id);
    expect(s.route).toBe(flagshipReport.kinematic_contradictions[0]);
  });

  it("keeps replay time inside the case", () => {
    for (let t = 0; t < 35; t += 0.5) {
      const { time } = at(t);
      expect(time).toBeGreaterThanOrEqual(0);
      expect(time).toBeLessThanOrEqual(flagship.duration_sec);
    }
  });
});
