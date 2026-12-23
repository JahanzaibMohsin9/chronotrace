import type { Claim, ExtractStatementResponse, ForensicCase } from "./types";
import { formatCaseTime } from "./api";

export type UntestedReason = Claim["untested_reason"];

/** Why a claim is on the record but not tested, in the reader's words. */
export const REASONS: Record<UntestedReason, string> = {
  "": "Test this claim",
  negated: "Says it did not happen",
  direction: "Only gives a direction",
  hearsay: "Second-hand account",
  not_named: "Statement does not name them",
  no_time: "No time given",
  outside_case: "Time is outside the case",
  quote_missing: "Quote not found in statement",
};

const UNTESTED_NOTE = "Recorded, not tested.";

export function insideCase(c: ForensicCase, t: number, tolerance: number) {
  const end = c.epoch_start_sec + c.duration_sec;
  return t + tolerance >= c.epoch_start_sec && t - tolerance <= end;
}

/** Case seconds for a clock time, choosing the day nearest the case start. */
export function parseCaseTime(epochLabel: string, clock: string) {
  const seconds = (text: string) => {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
    return m ? +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0) : null;
  };
  const base = seconds(epochLabel);
  const value = seconds(clock);
  if (base === null || value === null) return null;
  const day = 86400;
  const diff = (((value - base) % day) + day) % day;
  return diff > day / 2 ? diff - day : diff;
}

/** Apply an edit and keep the time check in step with it. */
export function editClaim(
  c: ForensicCase,
  claim: Claim,
  patch: Partial<Claim>,
) {
  const next = { ...claim, ...patch };
  // Choosing the person answers the question of who was meant.
  if ("actor_id" in patch && next.untested_reason === "not_named")
    next.untested_reason = "";
  if ("t_center_sec" in patch || "uncertainty_sec" in patch) {
    const inside = insideCase(c, next.t_center_sec, next.uncertainty_sec);
    if (
      inside &&
      (next.untested_reason === "outside_case" ||
        (next.untested_reason === "no_time" && "t_center_sec" in patch))
    )
      next.untested_reason = "";
    if (!inside && !next.untested_reason) next.untested_reason = "outside_case";
  }
  if (next.untested_reason !== claim.untested_reason)
    next.ambiguity_notes = [
      ...(next.untested_reason
        ? [`${UNTESTED_NOTE} ${REASONS[next.untested_reason]}.`]
        : []),
      ...next.ambiguity_notes.filter((n) => !n.startsWith(UNTESTED_NOTE)),
    ];
  return next;
}

/** One plain sentence saying how the claim was understood. */
export function describeClaim(c: ForensicCase, q: Claim) {
  const name = c.actors.find((a) => a.id === q.actor_id)?.name ?? q.actor_id;
  const actor = name.split(" (")[0];
  const place = (id?: string | null) =>
    c.landmarks.find((l) => l.id === id)?.name ?? "an unknown place";
  const time =
    q.untested_reason === "no_time"
      ? "no time given"
      : `${formatCaseTime(c.epoch_label, q.t_center_sec)} ± ${q.uncertainty_sec} s`;
  const no = q.untested_reason === "negated";
  if (q.claim_type === "presence") {
    const verb =
      q.untested_reason === "direction"
        ? "was heading toward"
        : no
          ? "was not at"
          : "was at";
    return `${actor} ${verb} ${place(q.landmark_id)}, ${time}.`;
  }
  const where =
    q.untested_reason === "direction"
      ? `heading toward ${place(q.landmark_id)}`
      : `at ${place(q.landmark_id)}`;
  return `From ${place(q.observer_landmark_id)}, ${q.source_name} ${no ? "did not see" : "saw"} ${actor} ${where}, ${time}.`;
}

export function confirmed(
  res: ExtractStatementResponse,
  claims: Claim[],
): ExtractStatementResponse {
  return { ...res, extracted_claims: claims };
}
