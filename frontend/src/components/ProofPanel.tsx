import {
  Route,
  Eye,
  ChevronRight,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  ForensicCase,
  AnalysisReport,
  KinematicProof,
  RayHitProof,
} from "@/lib/types";
import { useState } from "react";
import { enhanceBrief, formatCaseTime } from "@/lib/api";
interface Props {
  simulate: (
    ids: string[],
    speed?: number,
    drift?: number,
    time?: number,
  ) => void;
  caseData: ForensicCase;
  report: AnalysisReport | null;
  analyzing: boolean;
  povClaimId: string | null;
  onEnterPov: (p: RayHitProof) => void;
  highlightedKinematic: KinematicProof | null;
  onSelectKinematic: (p: KinematicProof | null) => void;
}
export default function ProofPanel({
  caseData: c,
  report: r,
  analyzing,
  povClaimId,
  onEnterPov,
  highlightedKinematic,
  onSelectKinematic,
  simulate,
}: Props) {
  if (!r) return <div className="p-4">Waiting for analysis</div>;
  const bad = r.global_status === "CONTRADICTION_UNSAT";
  return (
    <div className="findings" aria-busy={analyzing}>
      <div className={"verdict " + (bad ? "bad" : "good")}>
        {bad ? <ShieldAlert /> : <ShieldCheck />}
        <strong>
          {analyzing ? "Checking…" : bad ? "Inconsistent" : "Consistent"}
        </strong>
        <code>Z3 {bad ? "UNSAT" : "SAT"}</code>
      </div>
      <p>
        {r.total_claims_evaluated} active claims ·{" "}
        {r.maxsat.minimal_correction_set.length} flagged · {r.solver_runtime_ms}{" "}
        ms
      </p>
      {!!r.optical_proofs.length && (
        <h3>
          <Eye /> Sightlines at claim time
        </h3>
      )}
      {r.optical_proofs.map((p) => (
        <details key={p.claim_id}>
          <summary>
            <ChevronRight />
            <b>{p.source_name}</b>
            <span
              className={
                p.plausible &&
                (p.status === "CLEAR" ||
                  c.claims.find((q) => q.id === p.claim_id)?.check === "sound")
                  ? "good"
                  : "bad"
              }
            >
              {!p.in_frame
                ? "Out of view"
                : !p.plausible
                  ? "Below limit"
                  : c.claims.find((q) => q.id === p.claim_id)?.check === "sound"
                    ? "Audible"
                    : p.status === "CLEAR"
                      ? "Clear"
                      : p.status === "BLOCKED_STATIC"
                        ? "Static hit"
                        : "Moving hit"}
            </span>
          </summary>
          {p.measurement && <p>{p.measurement}</p>}
          <p>{p.explanation}</p>
          <Examination id={p.claim_id} report={r} />
          {p.nearest_clear != null && (
            <button
              className="studio-btn"
              onClick={() => simulate([p.claim_id], 0, 0, p.nearest_clear!)}
            >
              Simulate clear · T+{p.nearest_clear}s
            </button>
          )}
          <p>
            {Math.round(p.window_clear_ratio * 100)}% clear samples ·{" "}
            {p.ray_length_m} m ray
          </p>
          {p.blocked_intervals.map((i, j) => (
            <p key={j}>
              Blocked {formatCaseTime(c.epoch_label, i.t_start)} –{" "}
              {formatCaseTime(c.epoch_label, i.t_end)}
            </p>
          ))}
          <button
            className="studio-btn"
            aria-pressed={povClaimId === p.claim_id}
            onClick={() => onEnterPov(p)}
          >
            <Eye />
            View at {formatCaseTime(c.epoch_label, p.t_eval_sec)}
          </button>
        </details>
      ))}
      {!!r.kinematic_contradictions.length && (
        <h3>
          <Route /> Travel constraints
        </h3>
      )}
      {r.kinematic_contradictions.map((k) => {
        const chosen =
          highlightedKinematic?.contradiction_id === k.contradiction_id;
        return (
          <details key={k.contradiction_id}>
            <summary>
              <ChevronRight />
              <b>{k.actor_name.split(" (")[0]}</b>
              <span className="bad">
                {k.min_total_drift_sec != null ? (
                  "Joint conflict"
                ) : (
                  <>
                    {" "}
                    {(
                      k.min_required_time_sec - k.max_available_time_sec
                    ).toFixed(1)}{" "}
                    s short
                  </>
                )}
              </span>
            </summary>
            <p>{k.explanation}</p>
            <Examination id={k.contradiction_id} report={r} />
            {k.navigable_distance_m < 9999 && (
              <>
                <p>Test these claims in the full case</p>
                {k.required_speed_mps > 0 && (
                  <button
                    className="studio-btn"
                    onClick={() => simulate(k.claim_ids, k.required_speed_mps)}
                  >
                    Simulate {k.required_speed_mps} m/s
                  </button>
                )}
                <button
                  className="studio-btn"
                  onClick={() =>
                    simulate(k.claim_ids, 0, k.min_clock_drift_sec)
                  }
                >
                  Widen windows by {k.min_clock_drift_sec} s
                </button>
              </>
            )}
            <button
              className="studio-btn"
              aria-pressed={chosen}
              onClick={() => onSelectKinematic(chosen ? null : k)}
            >
              <Route />
              {chosen ? "Hide route" : "Inspect route"}
            </button>
            <details>
              <summary>SMT-LIB2 · {k.claim_ids.join(" / ")}</summary>
              <pre>{k.z3_smt_trace}</pre>
            </details>
          </details>
        );
      })}
      <h3>
        <Scale /> Weighted MaxSAT
      </h3>
      <details>
        <summary>
          <ChevronRight />
          Source credibility
        </summary>
        <p>{r.maxsat.summary}</p>
        {r.maxsat.source_credibility.map((s) => (
          <p key={s.source_id}>
            {s.source_name} · {s.reliability_score}% retained
          </p>
        ))}
      </details>
      {r.ambiguity_alerts.map((a, i) => (
        <p key={i}>
          {a.source_name} · {a.note}
        </p>
      ))}
      <details>
        <summary>
          <ChevronRight />
          Case notes
        </summary>
        <p>{c.summary}</p>
        <p>{r.responsible_ai_disclaimer}</p>
      </details>
    </div>
  );
}

function Examination({ id, report }: { id: string; report: AnalysisReport }) {
  const base = report.briefs.find((b) => b.id === id);
  const [answer, setAnswer] = useState<{
    report: AnalysisReport;
    brief?: typeof base;
    pending?: boolean;
  }>();
  if (!base) return null;
  const active = answer?.report === report ? answer : null;
  const brief = active?.brief ?? base;
  return (
    <section className="brief">
      <strong>Cross-Examination Brief</strong>
      <p>{base.fact}</p>
      <ol>
        {brief.questions.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ol>
      <button
        className="studio-btn"
        disabled={active?.pending || brief.provider !== "deterministic"}
        onClick={async () => {
          setAnswer({ report, pending: true });
          try {
            setAnswer({ report, brief: await enhanceBrief(report, id) });
          } catch {
            setAnswer({ report });
          }
        }}
      >
        {active?.pending
          ? "Reviewing proof…"
          : brief.provider !== "deterministic"
            ? `AI Counsel · ${brief.provider}`
            : "Enhance with AI Counsel (gpt-6-luna)"}
      </button>
      {active && !active.pending && brief.provider === "deterministic" && (
        <p role="status">AI unavailable. Showing the local brief.</p>
      )}
    </section>
  );
}
