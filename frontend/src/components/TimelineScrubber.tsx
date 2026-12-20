"use client";

import React from "react";
import { Pause, Play, Zap } from "lucide-react";
import type { AnalysisReport, ForensicCase } from "@/lib/types";
import { formatCaseTime } from "@/lib/api";

interface TimelineScrubberProps {
  caseData: ForensicCase;
  report: AnalysisReport | null;
  currentTimeSec: number;
  onChangeTime: (t: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  playbackSpeed: number;
  onCycleSpeed: () => void;
}

export default function TimelineScrubber({
  caseData,
  report,
  currentTimeSec,
  onChangeTime,
  isPlaying,
  onTogglePlay,
  playbackSpeed,
  onCycleSpeed,
}: TimelineScrubberProps) {
  const duration = Math.max(caseData.duration_sec, 1);

  // Build quick-jump markers from optical & dynamic events
  const markers: { t: number; label: string; kind: "danger" | "ok" }[] = [];
  if (report) {
    for (const op of report.optical_proofs) {
      markers.push({
        t: op.t_eval_sec,
        label:
          op.status === "BLOCKED_DYNAMIC"
            ? `Truck Occlusion (${formatCaseTime(caseData.epoch_label, op.t_eval_sec)})`
            : op.status === "BLOCKED_STATIC"
            ? `${op.source_name.split(" ")[0]} Wall Hit`
            : `${op.source_name.split(" ")[0]} Clear`,
        kind: op.status === "CLEAR" ? "ok" : "danger",
      });
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-800/90 bg-slate-950/90 px-4 py-2.5 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={onTogglePlay}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500 text-slate-950 shadow-[0_0_12px_rgba(6,182,212,0.45)] transition hover:bg-cyan-400"
            title={isPlaying ? "Pause timeline" : "Play 3D replay"}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px] fill-current" />
            )}
          </button>

          <button
            onClick={onCycleSpeed}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] font-semibold text-slate-300 hover:border-cyan-500/60"
            title="Playback speed"
          >
            {playbackSpeed}x
          </button>

          <div className="ml-1 font-mono text-xs text-slate-300">
            <span className="font-bold text-cyan-300">
              {formatCaseTime(caseData.epoch_label, currentTimeSec)}
            </span>
            <span className="mx-1.5 text-slate-600">/</span>
            <span className="text-slate-500">
              {formatCaseTime(caseData.epoch_label, duration)}
            </span>
          </div>
        </div>

        {/* Instant Event Jump Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {caseData.id === "harbor-street-hit-and-run" && (
            <button
              onClick={() => onChangeTime(248)}
              className="flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-950/60 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-900/70"
            >
              <Zap className="h-3 w-3" />
              Watch Truck Slice Laser (20:14:08 → 20:14:22)
            </button>
          )}
          {markers.slice(0, 3).map((m, idx) => (
            <button
              key={`${m.label}-${idx}`}
              onClick={() => onChangeTime(m.t)}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                m.kind === "danger"
                  ? "border-rose-500/40 bg-rose-950/50 text-rose-200 hover:bg-rose-900/60"
                  : "border-emerald-500/40 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrubbable Bar with Contradiction Ticks */}
      <div className="relative flex items-center pt-1">
        <input
          type="range"
          min={caseData.epoch_start_sec}
          max={duration}
          step={0.5}
          value={currentTimeSec}
          onChange={(e) => onChangeTime(parseFloat(e.target.value))}
          className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-cyan-400"
        />
        <div className="pointer-events-none absolute inset-x-0 top-1 h-2">
          {markers.map((m, i) => (
            <div
              key={i}
              style={{ left: `${Math.min(100, Math.max(0, (m.t / duration) * 100))}%` }}
              className={`absolute top-0 h-2 w-1 -translate-x-1/2 rounded-full ${
                m.kind === "danger" ? "bg-rose-500" : "bg-emerald-400"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
