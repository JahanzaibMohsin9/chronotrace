import type { Claim, ForensicCase } from "./types";

type Row = {
  actor_id: string;
  source_type: "gps" | "keycard";
  t: number;
  landmark_id?: string;
  x?: number;
  z?: number;
};
export function ingestLog(c: ForensicCase, raw: string) {
  const lines = raw.trim().split(/\r?\n/);
  const headers = lines[0].split(",").map((s) => s.trim());
  const rows: Row[] = raw.trim().startsWith("[")
    ? JSON.parse(raw)
    : lines
        .slice(1)
        .map((line) =>
          Object.fromEntries(
            line.split(",").map((s, i) => [headers[i], s.trim()]),
          ),
        );
  if (!rows.length || rows.length > 100)
    throw Error("Choose a log with 1–100 entries.");
  const updated = structuredClone(c);
  for (const row of rows) {
    const id = crypto.randomUUID().slice(0, 8),
      type = row.source_type,
      t = Number(row.t);
    if (
      !["gps", "keycard"].includes(type) ||
      !c.actors.some((a) => a.id === row.actor_id) ||
      !(t >= 0 && t <= c.duration_sec) ||
      String(row.t) === ""
    )
      throw Error("Check actor ID, source type and case seconds.");
    const landmark = row.landmark_id || id;
    if (!row.landmark_id) {
      const x = Number(row.x),
        z = Number(row.z),
        b = c.bounds;
      if (
        !(x >= b.min_x && x <= b.max_x && z >= b.min_z && z <= b.max_z) ||
        !String(row.x) ||
        !String(row.z)
      )
        throw Error("Expected local x,z coordinates within the scene.");
      updated.landmarks.push({
        id,
        name: "Log " + id,
        position: { x, y: 0, z },
        radius: 0.5,
        eye_height: 1.65,
        aliases: [],
        description: "",
      });
    } else if (!c.landmarks.some((l) => l.id === landmark))
      throw Error("Unknown landmark " + landmark);
    const quote = JSON.stringify(row),
      name = type.toUpperCase() + " · " + row.actor_id;
    const claim: Claim = {
      id,
      actor_id: row.actor_id,
      source_type: type,
      source_name: name,
      source_id: id,
      landmark_id: landmark,
      claim_type: "presence",
      quote_source: "statement",
      untested_reason: "",
      enabled: true,
      is_hard_evidence: true,
      t_center_sec: t,
      uncertainty_sec: 0,
      transport_mode:
        c.actors.find((a) => a.id === row.actor_id)?.role === "vehicle"
          ? "vehicle"
          : "walk",
      confidence: 1,
      ambiguity_notes: [],
      verbatim_quote: quote,
      quote_verified: true,
    };
    updated.claims.unshift(claim);
    updated.documents.unshift({
      id,
      author_name: name,
      source_type: type,
      role: "Record",
      raw_text: quote,
      submitted_label: "Log",
    });
  }
  return updated;
}

interface Speech {
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  start: () => void;
}
export function dictate(accept: (text: string) => void, error: () => void) {
  const browser = window as unknown as {
    SpeechRecognition?: new () => Speech;
    webkitSpeechRecognition?: new () => Speech;
  };
  const API = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!API) return error();
  const session = new API();
  session.onresult = (e) => accept(e.results[0][0].transcript);
  session.onerror = error;
  session.start();
}
