"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  Route,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type {
  AnalysisReport,
  ForensicCase,
  KinematicProof,
  RayHitProof,
} from "@/lib/types";
import { formatCaseTime } from "@/lib/api";

interface ProofPanelProps {
  caseData: ForensicCase;
  report: AnalysisReport | null;
  analyzing: boolean;
  povClaimId: string | null;
  onEnterPov: (proof: RayHitProof) => void;
  highlightedKinematic: KinematicProof | null;
  onSelectKinematic: (kp: KinematicProof | null) => void;
}

export default function ProofPanel({
  caseData,
  report,
  analyzing,
  povClaimId,
  onEnterPov,
  highlightedKinematic,
  onSelectKinematic,
}: ProofPanelProps) {
  const [expandedSmt, setExpandedSmt] = useState<Record<string, boolean>>({});

  const toggleSmt = (id: string) =>
    setExpandedSmt((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950/90">
      {/* Global Z3 Verdict Header */}
      <div className="border-b border-slate-800 p-3.5">
        {!report ? (
          <div className="font-mono text-xs text-slate-400">
            Running Z3 Formal Verification...
          </div>
        ) : (
          <div
            aria-busy={analyzing}
            className={`rounded-xl border p-3 transition-opacity duration-200 ${
              analyzing ? "opacity-70" : ""
            } ${
              report.global_status === "CONSISTENT_SAT"
                ? "border-emerald-500/50 bg-emerald-950/30"
                : "border-rose-500/60 bg-rose-950/30"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {report.global_status === "CONSISTENT_SAT" ? (
                  <ShieldCheck className="h-5 w-5 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-rose-400" />
                )}
                <div>
                  <div
                    className={`font-mono text-xs font-bold tracking-wider ${
                      report.global_status === "CONSISTENT_SAT"
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }`}
                  >
                    {report.global_status === "CONSISTENT_SAT"
                      ? "GLOBALLY CONSISTENT (Z3 SAT)"
                      : "CONTRADICTION PROVEN (Z3 UNSAT)"}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {report.kinematic_contradictions.length} Kinematic UNSAT ·{" "}
                    {
                      report.optical_proofs.filter((o) => o.status !== "CLEAR")
                        .length
                    }{" "}
                    Optical Occlusion(s)
                  </div>
                </div>
              </div>
              <div className="text-right font-mono text-[10px] text-slate-400">
                <div>{analyzing ? "Solving..." : `${report.solver_runtime_ms}ms`}</div>
                <div className="text-cyan-400">Z3 + 3D Ray</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Proofs */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
        {report && (
          <>
            {/* SECTION 1: 3D Optical Line-of-Sight Proofs */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Eye className="h-3.5 w-3.5 text-cyan-400" />
                3D Optical Sightline Proofs ({report.optical_proofs.length})
              </h3>
              <div className="space-y-2">
                {report.optical_proofs.map((op) => {
                  const isClear = op.status === "CLEAR";
                  const isPovActive = povClaimId === op.claim_id;
                  return (
                    <div
                      key={op.claim_id}
                      className={`rounded-xl border p-3 transition ${
                        isClear
                          ? "border-emerald-500/40 bg-emerald-950/15"
                          : "border-rose-500/50 bg-rose-950/20"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">
                          {op.claim_id} · {op.source_name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                            isClear
                              ? "bg-emerald-500/20 text-emerald-300"
                              : op.status === "BLOCKED_DYNAMIC"
                              ? "bg-amber-500/25 text-amber-200"
                              : "bg-rose-500/25 text-rose-200"
                          }`}
                        >
                          {op.status === "CLEAR"
                            ? "CLEAR RAY"
                            : op.status === "BLOCKED_DYNAMIC"
                            ? "MOVING OCCLUDER"
                            : "STATIC WALL HIT"}
                        </span>
                      </div>

                      <p className="mb-2 text-[11px] leading-relaxed text-slate-300">
                        {op.explanation}
                      </p>

                      {/* Technical Geometry Readout */}
                      <div className="mb-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-950/80 p-2 font-mono text-[10px]">
                        <div>
                          <div className="text-slate-500">EYE Y</div>
                          <div className="text-cyan-300">
                            {op.origin.y.toFixed(2)}m
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">
                            {isClear ? "RAY LEN" : "HIT DIST"}
                          </div>
                          <div className={isClear ? "text-emerald-300" : "text-rose-300"}>
                            {isClear
                              ? `${op.ray_length_m}m`
                              : `${op.hit_distance_m?.toFixed(1)}m`}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">WINDOW CLEAR</div>
                          <div className="text-slate-200">
                            {Math.round(op.window_clear_ratio * 100)}%
                          </div>
                        </div>
                      </div>

                      {op.blocked_intervals.length > 0 && (
                        <div className="mb-2 font-mono text-[10px] text-amber-300">
                          Blocked Window:{" "}
                          {op.blocked_intervals
                            .map(
                              (bi) =>
                                `${formatCaseTime(
                                  caseData.epoch_label,
                                  bi.t_start
                                )}–${formatCaseTime(
                                  caseData.epoch_label,
                                  bi.t_end
                                )} (${bi.occluder_name})`
                            )
                            .join(", ")}
                        </div>
                      )}

                      <button
                        onClick={() => onEnterPov(op)}
                        className={`flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-bold transition ${
                          isPovActive
                            ? "border-cyan-400 bg-cyan-500/25 text-cyan-100"
                            : "border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {isPovActive
                          ? "Active in Witness Eye POV"
                          : "Jump to First-Person Witness Eye POV"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* SECTION 2: Z3 Pass 1 & 2 Kinematic UNSAT Cores */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Cpu className="h-3.5 w-3.5 text-amber-400" />
                Z3 Kinematic UNSAT Proofs ({report.kinematic_contradictions.length})
              </h3>
              {report.kinematic_contradictions.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  All navigable travel schedules satisfy physical speed limits
                  within declared uncertainty windows (SAT).
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.kinematic_contradictions.map((kp) => {
                    const isFocused =
                      highlightedKinematic?.contradiction_id ===
                      kp.contradiction_id;
                    const smtOpen = !!expandedSmt[kp.contradiction_id];
                    return (
                      <div
                        key={kp.contradiction_id}
                        className="rounded-xl border border-amber-500/50 bg-amber-950/15 p-3"
                      >
                        <div className="mb-1 flex items-center justify-between">
                          <span className="font-semibold text-amber-200">
                            {kp.actor_name}
                          </span>
                          <span className="rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-200">
                            Z3 UNSAT CORE
                          </span>
                        </div>

                        <p className="mb-2 text-[11px] leading-relaxed text-slate-300">
                          {kp.explanation}
                        </p>

                        {/* Navigable vs Euclidean & Sensitivity Margin Grid */}
                        <div className="mb-2 grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950/85 p-2 font-mono text-[10px]">
                          <div>
                            <div className="text-slate-500">NAVIGABLE PATH</div>
                            <div className="font-bold text-amber-300">
                              {kp.navigable_distance_m}m{" "}
                              <span className="font-normal text-slate-500">
                                (vs {kp.euclidean_distance_m}m straight)
                              </span>
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">MIN CLOCK DRIFT</div>
                            <div className="font-bold text-rose-300">
                              ±{kp.min_clock_drift_sec}s required
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">ALLOWED WINDOW</div>
                            <div className="text-slate-200">
                              ≤ {kp.max_available_time_sec}s
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">NEEDED / SPEED</div>
                            <div className="text-rose-300">
                              ≥ {kp.min_required_time_sec}s ({kp.required_speed_mps}{" "}
                              m/s)
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              onSelectKinematic(isFocused ? null : kp)
                            }
                            className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                              isFocused
                                ? "border-amber-400 bg-amber-500/25 text-amber-100"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                            }`}
                          >
                            <Route className="h-3.5 w-3.5" />
                            {isFocused ? "Showing 3D Route" : "Focus 3D Route"}
                          </button>

                          <button
                            onClick={() => toggleSmt(kp.contradiction_id)}
                            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] text-slate-300 hover:border-cyan-500/50"
                          >
                            <Terminal className="h-3 w-3" />
                            SMT
                            {smtOpen ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        {smtOpen && (
                          <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-black/80 p-2 font-mono text-[10px] leading-relaxed text-emerald-300">
                            {kp.z3_smt_trace}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SECTION 3: Pass 3 Z3 Weighted MaxSAT Witness Credibility Graph */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Scale className="h-3.5 w-3.5 text-indigo-400" />
                Pass 3 · MaxSAT Witness Credibility Graph
              </h3>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <p className="mb-2.5 text-[11px] text-slate-300">
                  {report.maxsat.summary}
                </p>

                <div className="space-y-2">
                  {report.maxsat.source_credibility.map((src) => (
                    <div key={src.source_id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-200">
                          {src.source_name}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            src.reliability_score === 100
                              ? "text-emerald-400"
                              : src.reliability_score > 0
                              ? "text-amber-400"
                              : "text-rose-400"
                          }`}
                        >
                          {src.reliability_score}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          style={{ width: `${Math.max(4, src.reliability_score)}%` }}
                          className={`h-full rounded-full transition-all ${
                            src.reliability_score === 100
                              ? "bg-emerald-500"
                              : src.reliability_score > 0
                              ? "bg-amber-500"
                              : "bg-rose-500"
                          }`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Ambiguity Alerts */}
            {report.ambiguity_alerts.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Ambiguity Cards ({report.ambiguity_alerts.length})
                </div>
                {report.ambiguity_alerts.map((a, i) => (
                  <div key={i} className="mt-1 text-[11px] text-amber-100/90">
                    <strong>{a.claim_id}:</strong> {a.note}
                  </div>
                ))}
              </div>
            )}

            {/* Responsible AI Disclaimer */}
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-2.5 text-[10px] leading-relaxed text-slate-500">
              <strong className="text-slate-400">Responsible AI Notice:</strong>{" "}
              {report.responsible_ai_disclaimer}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
