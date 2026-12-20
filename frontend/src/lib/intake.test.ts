import { describe, expect, it } from "vitest";
import { flagship } from "./__fixtures__";
import { ingestLog } from "./intake";

const actor = flagship.actors[0].id;
const landmark = flagship.landmarks[0].id;

describe("ingestLog", () => {
  it("imports CSV rows by landmark or by coordinates", () => {
    const csv = [
      "source_type,actor_id,t,landmark_id,x,z",
      `gps,${actor},0,,-24,-12`,
      `keycard,${actor},25,${landmark},,`,
    ].join("\n");
    const out = ingestLog(flagship, csv);
    expect(out.claims.length).toBe(flagship.claims.length + 2);
    expect(out.landmarks.length).toBe(flagship.landmarks.length + 1);
    const [keycard, gps] = out.claims;
    expect(keycard).toMatchObject({
      source_type: "keycard",
      landmark_id: landmark,
      t_center_sec: 25,
      is_hard_evidence: true,
      quote_verified: true,
    });
    expect(gps.source_type).toBe("gps");
    expect(out.landmarks.at(-1)!.position).toMatchObject({ x: -24, z: -12 });
    // The source case is left untouched.
    expect(flagship.claims.length).toBe(out.claims.length - 2);
  });

  it("imports a JSON array with the same fields", () => {
    const out = ingestLog(
      flagship,
      JSON.stringify([{ source_type: "gps", actor_id: actor, t: 3, landmark_id: landmark }]),
    );
    expect(out.claims[0]).toMatchObject({ t_center_sec: 3, landmark_id: landmark });
    expect(out.documents[0].submitted_label).toBe("Log");
  });

  it.each([
    ["an unknown actor", `gps,NOBODY,0,${landmark},,`, /actor ID/],
    ["a time outside the case", `gps,${actor},99999,${landmark},,`, /case seconds/],
    ["an unsupported source", `email,${actor},0,${landmark},,`, /source type/],
    ["an unknown landmark", `gps,${actor},0,LM_NOWHERE,,`, /Unknown landmark/],
    ["coordinates outside the scene", `gps,${actor},0,,99999,0`, /within the scene/],
  ])("rejects %s", (_, row, message) => {
    expect(() =>
      ingestLog(flagship, `source_type,actor_id,t,landmark_id,x,z\n${row}`),
    ).toThrow(message);
  });

  it("limits a log to 100 rows", () => {
    const rows = Array.from({ length: 101 }, () => `gps,${actor},1,${landmark},,`);
    expect(() =>
      ingestLog(flagship, ["source_type,actor_id,t,landmark_id,x,z", ...rows].join("\n")),
    ).toThrow(/1–100/);
  });
});
