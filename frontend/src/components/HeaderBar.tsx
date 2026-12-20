"use client";

import React from "react";
import {
  Download,
  Radar,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ForensicCase, ProviderStatus } from "@/lib/types";

interface HeaderBarProps {
  cases: ForensicCase[];
  activeCaseId: string;
  onSelectCase: (id: string) => void;
  providerStatus: ProviderStatus | null;
  onOpenBenchmark: () => void;
  onExportDossier: () => void;
}

export default function HeaderBar({
  cases,
  activeCaseId,
  onSelectCase,
  providerStatus,
  onOpenBenchmark,
  onExportDossier,
}: HeaderBarProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/95 px-4 py-2.5 backdrop-blur-md">
      {/* Brand */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/50 bg-cyan-500/15 shadow-[0_0_20px_rgba(6,182,212,0.25)]">
          <Radar className="h-5 w-5 text-cyan-300" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-extrabold tracking-tight text-slate-100">
              ChronoTrace
            </h1>
            <span className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
              Z3 + 3D RAYCAST
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            3D Spatial-Temporal Incident Reconstruction &amp; Formal
            Contradiction Solver
          </p>
        </div>
      </div>

      {/* 3 Flagship Case Switcher */}
      <div className="flex flex-wrap items-center gap-1.5">
        {cases.map((c) => {
          const active = c.id === activeCaseId;
          return (
            <button
              key={c.id}
              onClick={() => onSelectCase(c.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-[0_0_12px_rgba(34,211,238,0.2)]"
                  : "border-slate-800 bg-slate-900/80 text-slate-400 hover:border-slate-600 hover:text-slate-200"
              }`}
            >
              {c.title}
            </button>
          );
        })}
      </div>

      {/* Right Utility Controls */}
      <div className="flex items-center gap-2">
        {providerStatus && (
          <div className="hidden items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[10px] text-slate-300 xl:flex">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
            <span>
              {providerStatus.openai_configured
                ? `Primary: ${providerStatus.openai_model}`
                : providerStatus.deepseek_configured
                ? `Primary: ${providerStatus.deepseek_model}`
                : "Offline Catalog Parser ($0)"}
            </span>
          </div>
        )}

        <button
          onClick={onOpenBenchmark}
          className="flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          25-Case Benchmark
        </button>

        <button
          onClick={onExportDossier}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/60"
        >
          <Download className="h-3.5 w-3.5" />
          Export Proof
        </button>
      </div>
    </header>
  );
}
