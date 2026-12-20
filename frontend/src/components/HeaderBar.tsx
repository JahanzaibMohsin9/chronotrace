"use client";

import React from "react";
import { ChevronDown, Download, Radar, ShieldCheck, Sparkles } from "lucide-react";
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
  const providerLabel = providerStatus
    ? providerStatus.openai_configured
      ? providerStatus.openai_model
      : providerStatus.deepseek_configured
      ? providerStatus.deepseek_model
      : "Offline parser"
    : null;

  return (
    <header className="flex items-center gap-3 border-b border-slate-800/90 bg-slate-950/95 px-3 py-2.5 backdrop-blur-md sm:px-4">
      {/* Brand */}
      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/50 bg-cyan-500/15 shadow-[0_0_20px_rgba(6,182,212,0.25)]">
          <Radar className="h-5 w-5 text-cyan-300" aria-hidden />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-extrabold leading-tight tracking-tight text-slate-100">
            ChronoTrace
          </h1>
          <p className="hidden text-[11px] leading-tight text-slate-400 2xl:block">
            Incident reconstruction &amp; contradiction solver
          </p>
        </div>
      </div>

      {/* Case switcher: segmented control on wide screens, select below */}
      <div className="flex min-w-0 flex-1 justify-center">
        <div
          role="group"
          aria-label="Case"
          className="hidden items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-900/70 p-0.5 xl:flex"
        >
          {cases.map((c) => {
            const active = c.id === activeCaseId;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectCase(c.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  active
                    ? "bg-cyan-500/20 text-cyan-100 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.6)]"
                    : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
                }`}
              >
                {c.title}
              </button>
            );
          })}
        </div>

        <label className="relative w-full max-w-xs xl:hidden">
          <span className="sr-only">Case</span>
          <select
            value={activeCaseId}
            onChange={(e) => onSelectCase(e.target.value)}
            className="w-full appearance-none truncate rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-100 focus:border-cyan-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
          />
        </label>
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-2">
        {providerLabel && (
          <div
            className="hidden items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 2xl:flex"
            title="Statement extraction provider"
          >
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" aria-hidden />
            {providerLabel}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenBenchmark}
          aria-label="Open 25-case benchmark"
          className="flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:px-3"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Benchmark</span>
        </button>

        <button
          type="button"
          onClick={onExportDossier}
          aria-label="Export proof as JSON"
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 sm:px-3"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Export</span>
        </button>
      </div>
    </header>
  );
}
