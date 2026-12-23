import { describe, expect, it } from "vitest";
import { flagship } from "@/lib/__fixtures__";
import type { Claim } from "@/lib/types";
import { describeClaim, editClaim, parseCaseTime } from "./review";

const sighting: Claim = {
  ...flagship.claims.find((q) => q.id === "C3")!,
  source_name: "Reviewer",
  untested_reason: "",
  ambiguity_notes: ["The time is approximate."],
};

describe("claim review", () => {
  it("reads clock times against the case start, across midnight", () => {
    expect(parseCaseTime("20:10:00", "20:14:15")).toBe(255);
    expect(parseCaseTime("20:10:00", "20:09")).toBe(-60);
    expect(parseCaseTime("23:59:30", "00:00:10")).toBe(40);
    expect(parseCaseTime("20:10:00", "")).toBeNull();
  });

  it("says plainly what was understood", () => {
    expect(describeClaim(flagship, sighting)).toMatch(
      /^From Harbor Pharmacy Entrance, Reviewer saw .*Silver Sedan.* at First Metro Bank North Alley, 20:14:55 ± 10 s\.$/,
    );
    const denied = { ...sighting, untested_reason: "negated" as const };
    expect(describeClaim(flagship, denied)).toContain("Reviewer did not see");
  });

  it("stops testing a claim moved outside the case, and resumes when it returns", () => {
    const late = editClaim(flagship, sighting, { t_center_sec: 900 });
    expect(late.untested_reason).toBe("outside_case");
    expect(late.ambiguity_notes[0]).toMatch(/^Recorded, not tested\./);
    const back = editClaim(flagship, late, { t_center_sec: 295 });
    expect(back.untested_reason).toBe("");
    expect(back.ambiguity_notes).toEqual(["The time is approximate."]);
  });

  it("never clears a reason that has nothing to do with time", () => {
    const denied = { ...sighting, untested_reason: "negated" as const };
    expect(
      editClaim(flagship, denied, { t_center_sec: 290 }).untested_reason,
    ).toBe("negated");
  });

  it("starts testing once a missing time is supplied", () => {
    const untimed = { ...sighting, untested_reason: "no_time" as const };
    expect(describeClaim(flagship, untimed)).toContain("no time given");
    expect(
      editClaim(flagship, untimed, { uncertainty_sec: 5 }).untested_reason,
    ).toBe("no_time");
    expect(
      editClaim(flagship, untimed, { t_center_sec: 290 }).untested_reason,
    ).toBe("");
  });

  it("starts testing once a person says who was meant", () => {
    const unnamed = { ...sighting, untested_reason: "not_named" as const };
    expect(
      editClaim(flagship, unnamed, { actor_id: "ACT_MARCUS" }).untested_reason,
    ).toBe("");
  });

  it("lets a person decide to test a claim anyway", () => {
    const denied = editClaim(flagship, sighting, {
      untested_reason: "negated",
    });
    expect(denied.ambiguity_notes).toHaveLength(2);
    const tested = editClaim(flagship, denied, { untested_reason: "" });
    expect(tested.ambiguity_notes).toEqual(["The time is approximate."]);
  });
});
