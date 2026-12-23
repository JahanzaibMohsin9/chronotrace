import { useRef, useState } from "react";
import {
  Play,
  Pause,
  ChevronDown,
  ChevronUp,
  SkipBack,
  Diamond,
  UserRound,
  Truck,
  Car,
} from "lucide-react";
import { formatCaseTime } from "@/lib/api";
import type { AnalysisReport, Claim, ForensicCase } from "@/lib/types";

interface TimelineProps {
  caseData: ForensicCase;
  report: AnalysisReport | null;
  currentTimeSec: number;
  isPlaying: boolean;
  playbackSpeed: number;
  onChangeTime: (t: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onUpdate: (id: string, patch: Partial<Claim>) => void;
}
export default function TimelineScrubber({
  caseData: c,
  report,
  currentTimeSec: t,
  isPlaying,
  playbackSpeed,
  onChangeTime,
  onTogglePlay,
  onCycleSpeed,
  onUpdate,
}: TimelineProps) {
  const [fold, setFold] = useState(false);
  const drag = useRef<{
    claim?: Claim;
    edge?: boolean;
    x: number;
    width: number;
  }>(null);
  const duration = c.duration_sec,
    pct = (s: number) => (100 * s) / duration + "%";
  function position(lo: number, hi: number) {
    return {
      left: pct(Math.max(lo, 0)),
      width: pct(Math.min(duration, hi) - Math.max(0, lo)),
    };
  }
  function scrub(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const seconds = ((e.clientX - d.x) * duration) / d.width;
    const q = d.claim;
    const clamp = (v: number) =>
      Math.max(0, Math.min(duration, Math.round(v * 10) / 10));
    if (!q) onChangeTime(clamp(seconds));
    else if (d.edge)
      onUpdate(q.id, { uncertainty_sec: clamp(q.uncertainty_sec + seconds) });
    else onUpdate(q.id, { t_center_sec: clamp(q.t_center_sec + seconds) });
  }
  function begin(e: React.PointerEvent<HTMLElement>, q?: Claim, edge = false) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const bounds = e.currentTarget.closest(".lane")!.getBoundingClientRect();
    drag.current = {
      claim: q,
      edge,
      x: q ? e.clientX : bounds.left,
      width: bounds.width,
    };
    if (!q) scrub(e);
  }
  return (
    <footer className="timeline">
      <div className="transport">
        <button
          className="studio-btn"
          title="Start"
          onClick={() => onChangeTime(0)}
        >
          <SkipBack />
        </button>
        <button
          className="studio-btn play"
          title={isPlaying ? "Pause" : "Play"}
          onClick={onTogglePlay}
        >
          {isPlaying ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <button
          className="studio-btn"
          title="Playback rate"
          onClick={onCycleSpeed}
        >
          {playbackSpeed}×
        </button>
        <b>{formatCaseTime(c.epoch_label, t)}</b>
        <select
          aria-label="Key moments"
          value=""
          onChange={(e) => onChangeTime(+e.target.value)}
        >
          <option value="" disabled>
            Moments
          </option>
          {Object.entries(c.moments).map(([name, time]) => (
            <option key={name} value={time}>
              {name}
            </option>
          ))}
        </select>
        <small>
          Drag a window to retime · Drag its right edge to change ±σ
        </small>
        <button
          className="studio-btn"
          aria-label="Toggle tracks"
          aria-expanded={!fold}
          onClick={() => setFold(!fold)}
        >
          {fold ? <ChevronUp /> : <ChevronDown />}
        </button>
      </div>
      {!fold && (
        <div
          className="tracks"
          onPointerMove={scrub}
          onLostPointerCapture={() => (drag.current = null)}
          onPointerUp={() => (drag.current = null)}
        >
          <div className="track ruler">
            <span>Case time</span>
            <div className="lane" onPointerDown={(e) => begin(e)}>
              {Array.from({ length: 11 }, (_, i) => (
                <em key={i} style={{ left: i * 10 + "%" }}>
                  {Math.round((i * duration) / 10)}s
                </em>
              ))}
              <input
                aria-label="Replay time"
                type="range"
                min={0}
                max={duration}
                step=".1"
                value={t}
                onChange={(e) => onChangeTime(+e.target.value)}
              />
              <i style={{ left: pct(t) }} />
            </div>
          </div>
          {[...c.actors, ...c.dynamic_occluders].map((a) => {
            const Icon =
              "kind" in a ? Truck : a.role === "vehicle" ? Car : UserRound;
            const claims = c.claims.filter(
              (q) => q.enabled && (q.observer_id || q.actor_id) === a.id,
            );
            const intervals = report?.optical_proofs.flatMap((p) =>
              p.blocked_intervals.filter(
                (i) =>
                  i.occluder_id === a.id ||
                  claims.some((q) => q.id === p.claim_id),
              ),
            );
            return (
              <div className="track" key={a.id}>
                <span title={a.name}>
                  <Icon />
                  {"kind" in a ? a.kind : a.name.split(" (")[0]}
                </span>
                <div className="lane" onPointerDown={(e) => begin(e)}>
                  {a.keyframes
                    .filter((p) => p.t <= duration)
                    .map((p, i) => (
                      <Diamond key={i} style={{ left: pct(p.t) }} />
                    ))}
                  {claims.map((q) => {
                    const label =
                      q.source_name +
                      " · " +
                      q.t_center_sec +
                      "s ±" +
                      q.uncertainty_sec +
                      "s";
                    return (
                      <div
                        className={
                          "window" + (q.untested_reason ? " recorded" : "")
                        }
                        key={q.id}
                        style={position(
                          q.t_center_sec - q.uncertainty_sec,
                          q.t_center_sec + q.uncertainty_sec,
                        )}
                      >
                        {[false, true].map((edge) => (
                          <button
                            key={String(edge)}
                            title={label + (edge ? " · Resize" : " · Move")}
                            aria-label={
                              (edge ? "Uncertainty " : "Time ") + label
                            }
                            onPointerDown={(e) => begin(e, q, edge)}
                            onKeyDown={(e) => {
                              if (!["ArrowLeft", "ArrowRight"].includes(e.key))
                                return;
                              e.preventDefault();
                              const key = edge
                                ? "uncertainty_sec"
                                : "t_center_sec";
                              onUpdate(q.id, {
                                [key]: Math.max(
                                  0,
                                  Math.min(
                                    duration,
                                    q[key] + (e.key === "ArrowLeft" ? -1 : 1),
                                  ),
                                ),
                              });
                            }}
                          />
                        ))}
                      </div>
                    );
                  })}
                  {intervals?.map((i, j) => (
                    <u key={j} style={position(i.t_start, i.t_end)} />
                  ))}
                  <i style={{ left: pct(t) }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </footer>
  );
}
