import { useState } from "react";
import { Check, Quote, TriangleAlert } from "lucide-react";
import type {
  Claim,
  ExtractStatementResponse,
  ForensicCase,
} from "@/lib/types";
import { formatCaseTime } from "@/lib/api";
import {
  REASONS,
  describeClaim,
  editClaim,
  parseCaseTime,
  type UntestedReason,
} from "@/lib/review";

/** Shows how a statement was understood. Nothing is tested until it is confirmed. */
export default function ClaimReview({
  caseData: c,
  result,
  onConfirm,
  onDiscard,
}: {
  caseData: ForensicCase;
  result: ExtractStatementResponse;
  onConfirm: (claims: Claim[]) => void;
  onDiscard: () => void;
}) {
  const [drafts, setDrafts] = useState(result.extracted_claims);
  const [skipped, setSkipped] = useState<string[]>([]);
  const kept = drafts.filter((q) => !skipped.includes(q.id));
  const tested = kept.filter((q) => !q.untested_reason).length;
  const edit = (id: string, patch: Partial<Claim>) =>
    setDrafts((all) =>
      all.map((q) => (q.id === id ? editClaim(c, q, patch) : q)),
    );

  return (
    <section className="review" aria-labelledby="review-title">
      <h3 id="review-title">
        {drafts.length
          ? "Here is what I understood"
          : "I could not place this statement"}
      </h3>
      <p>
        {drafts.length
          ? "Check each claim before it is tested. You can correct anything."
          : "Nothing matched a person and place in this scene. Add a place name and a time, then try again."}
      </p>
      {drafts.map((q, i) => {
        const off = skipped.includes(q.id);
        return (
          <fieldset key={q.id} disabled={off} className={off ? "off" : ""}>
            <legend>Claim {i + 1}</legend>
            <strong>{describeClaim(c, q)}</strong>
            <blockquote>
              <Quote size={12} aria-hidden /> {q.verbatim_quote || "No quote"}
            </blockquote>
            {q.ambiguity_notes.map((n) => (
              <p className="note" key={n}>
                <TriangleAlert size={12} aria-hidden /> {n}
              </p>
            ))}
            <div className="fields">
              <label>
                Who
                <select
                  value={q.actor_id}
                  onChange={(e) => edit(q.id, { actor_id: e.target.value })}
                >
                  {c.actors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Where
                <select
                  value={q.landmark_id}
                  onChange={(e) => edit(q.id, { landmark_id: e.target.value })}
                >
                  {c.landmarks.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              {q.claim_type === "observation" && (
                <label>
                  Seen from
                  <select
                    value={q.observer_landmark_id ?? ""}
                    onChange={(e) =>
                      edit(q.id, { observer_landmark_id: e.target.value })
                    }
                  >
                    {c.landmarks.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Time
                <input
                  type="time"
                  step={1}
                  value={formatCaseTime(c.epoch_label, q.t_center_sec)}
                  onChange={(e) => {
                    const t = parseCaseTime(c.epoch_label, e.target.value);
                    if (t !== null) edit(q.id, { t_center_sec: t });
                  }}
                />
              </label>
              <label>
                Give or take (s)
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={q.uncertainty_sec}
                  onChange={(e) =>
                    edit(q.id, {
                      uncertainty_sec: Math.min(
                        600,
                        Math.max(0, Number(e.target.value) || 0),
                      ),
                    })
                  }
                />
              </label>
              <label>
                Handling
                <select
                  value={q.untested_reason}
                  onChange={(e) =>
                    edit(q.id, {
                      untested_reason: e.target.value as UntestedReason,
                    })
                  }
                >
                  {Object.entries(REASONS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {value ? `Record only: ${label}` : label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>
        );
      })}
      {drafts.length > 1 && (
        <div className="keep">
          {drafts.map((q, i) => (
            <label key={q.id}>
              <input
                type="checkbox"
                checked={!skipped.includes(q.id)}
                onChange={(e) =>
                  setSkipped((ids) =>
                    e.target.checked
                      ? ids.filter((id) => id !== q.id)
                      : [...ids, q.id],
                  )
                }
              />{" "}
              Keep claim {i + 1}
            </label>
          ))}
        </div>
      )}
      <div className="review-actions">
        {drafts.length > 0 && (
          <button
            className="confirm"
            disabled={!kept.length}
            onClick={() => onConfirm(kept)}
          >
            <Check size={14} aria-hidden />
            {tested
              ? `Confirm and test ${tested} claim${tested === 1 ? "" : "s"}`
              : "Confirm and record"}
          </button>
        )}
        <button className="studio-btn" onClick={onDiscard}>
          {drafts.length ? "Discard" : "Edit statement"}
        </button>
      </div>
    </section>
  );
}
