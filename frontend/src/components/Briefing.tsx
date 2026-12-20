import { useState, useEffect } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { ForensicCase, AnalysisReport, RayHitProof } from "@/lib/types";

function measure(p: RayHitProof) {
  if (p.measurement.startsWith("Sound delay")) return p.measurement;
  const hit = p.occluder_name
    ? `${p.occluder_name} at ${p.hit_distance_m} m`
    : p.in_frame
      ? "Clear path"
      : "Outside sensor coverage";
  return `${p.ray_length_m} m sightline · ${hit} · ${(100 * p.window_clear_ratio).toFixed(0)}% clear samples`;
}

export function briefing(c: ForensicCase, r: AnalysisReport, t: number) {
  const proofs = r.optical_proofs;
  const visual = proofs.filter((p) => !p.measurement.startsWith("Sound delay"));
  const first =
    visual.find((p) => p.status === "BLOCKED_STATIC") ?? visual[0] ?? proofs[0];
  const moving =
    visual.find((p) => p.status === "BLOCKED_DYNAMIC") ??
    visual.find((p) =>
      p.blocked_intervals.some((i) =>
        c.dynamic_occluders.some((o) => o.id === i.occluder_id),
      ),
    );
  const second =
    moving ??
    proofs.find((p) => !p.plausible && p !== first) ??
    visual.find((p) => p !== first) ??
    first;
  const route = r.kinematic_contradictions[0];
  const act = t < 7 ? 1 : t < 14 ? 2 : t < 26 ? 3 : 4;
  const focus = act === 2 ? first : act === 3 ? second : undefined;
  const baseTime = focus?.t_eval_sec ?? c.initial_time;
  const interval = moving?.blocked_intervals.find((i) =>
    c.dynamic_occluders.some((o) => o.id === i.occluder_id),
  );
  const crossing =
    moving?.status === "BLOCKED_DYNAMIC"
      ? baseTime
      : interval
        ? (interval.t_start + interval.t_end) / 2
        : baseTime;
  const replay =
    act === 4 && route
      ? route.t1_interval[0] +
        route.max_available_time_sec * (0.25 + (0.5 * (t - 26)) / 9)
      : act === 3 && moving
        ? crossing + (t - 20) * 0.6
        : baseTime;
  const flagged = r.maxsat.minimal_correction_set;
  let headline = c.title,
    math = `${r.total_claims_evaluated} active claims · ${proofs.length} observation tests · ${c.obstacles.length} fixed obstacles`;
  let narration = `${headline}. We will test ${r.total_claims_evaluated} claims against the reconstructed scene.`;
  if (act === 2 || act === 3) {
    const acoustic = focus?.measurement.startsWith("Sound delay");
    headline = focus
      ? `${focus.source_name} · ${acoustic ? "Sound transmission" : act === 2 ? "Witness eye" : moving ? "Moving obstruction" : "Visibility field"}`
      : act === 2
        ? "Recorded positions"
        : "Time windows";
    math = focus
      ? measure(focus)
      : `${c.landmarks.length} landmarks · ${c.actors.length} actors · ${c.duration_sec} s on the case clock`;
    narration = focus
      ? acoustic
        ? math
        : focus.occluder_name
          ? `${focus.source_name}. The sightline meets ${focus.occluder_name} after ${focus.hit_distance_m} metres.`
          : `${focus.source_name}. ${math}`
      : math;
  }
  if (act === 4) {
    const verdict = r.global_status === "CONSISTENT_SAT" ? "SAT" : "UNSAT";
    headline = `Z3 ${verdict} · ${flagged.length ? "Review " + flagged.join(", ") : "No conflicts detected"}`;
    math = route
      ? route.min_total_drift_sec != null
        ? `${route.claim_ids.length} stops · ${route.navigable_distance_m} m · ${route.min_total_drift_sec} s minimum total clock adjustment`
        : `${route.navigable_distance_m} m route · ${route.min_required_time_sec} s required · ${route.max_available_time_sec} s available · ±${route.min_clock_drift_sec} s per window`
      : `MaxSAT · ${r.maxsat.consistent_claim_ids.length} of ${r.total_claims_evaluated} claims retained · ${flagged.length} flagged`;
    narration =
      route && route.min_total_drift_sec == null
        ? `The route requires ${route.min_required_time_sec} seconds. Only ${route.max_available_time_sec} are available. Review ${flagged.length} flagged claims.`
        : math;
  }
  return {
    act,
    headline,
    math,
    narration,
    time: Math.max(0, Math.min(c.duration_sec, replay)),
    focus: focus?.claim_id,
    route: act === 4 ? route : null,
    xray: act === 2 && t >= 10 && !!first?.occluder_name,
  };
}

export default function Briefing({
  shot,
  t,
}: {
  shot: ReturnType<typeof briefing>;
  t: number;
}) {
  const [voice, setVoice] = useState(false);
  const [failed, setFailed] = useState(false);
  const { narration } = shot;
  useEffect(() => {
    if (!voice || !("speechSynthesis" in window)) return;
    const speech = window.speechSynthesis;
    const line = new SpeechSynthesisUtterance(narration);
    line.lang = "en-US";
    line.onerror = (e) => {
      if (!["canceled", "interrupted"].includes(e.error)) {
        setFailed(true);
        setVoice(false);
      }
    };
    speech.speak(line);
    return () => {
      line.onerror = null;
      speech.cancel();
    };
  }, [voice, narration, shot.act]);
  const supported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  return (
    <section className="briefing glass">
      <div>
        <span>ACT 0{shot.act} / 04</span> Courtroom briefing
        <button
          aria-pressed={voice}
          disabled={!supported}
          onClick={() => {
            setFailed(false);
            setVoice(!voice);
          }}
        >
          {voice ? <Volume2 size={14} /> : <VolumeX size={14} />}{" "}
          {!supported || failed
            ? "Voice unavailable"
            : voice
              ? "Voice on"
              : "Voice off"}
        </button>
      </div>
      <h2>{shot.headline}</h2>
      <p>{shot.math}</p>
      <i style={{ transform: "scaleX(" + t / 35 + ")" }} />
    </section>
  );
}
