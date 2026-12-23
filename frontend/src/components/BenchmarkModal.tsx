"use client";

import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Play, ShieldCheck, X, XCircle } from "lucide-react";
import type { BenchmarkSuiteReport } from "@/lib/types";
import { runBenchmarkApi } from "@/lib/api";

interface BenchmarkModalProps {
  onClose: () => void;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// The suite is deterministic, so keep the last result across openings.
let cachedReport: BenchmarkSuiteReport | null = null;

const READERS: Record<string, string> = {
  "gpt-6-luna": "GPT-6 Luna",
  "deepseek-flash": "DeepSeek Flash",
  "scene-catalog-parser-v1": "Offline parser",
};

/** Mount only while open. */
export default function BenchmarkModal({ onClose }: BenchmarkModalProps) {
  const [data, setData] = useState<BenchmarkSuiteReport | null>(cachedReport);
  const [loading, setLoading] = useState(() => cachedReport === null);
  const [error, setError] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<string>("all");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const applyResult = (res: BenchmarkSuiteReport) => {
    cachedReport = res;
    setData(res);
    setLoading(false);
  };
  const applyError = (e: unknown) => {
    setError(e instanceof Error ? e.message : "Benchmark failed");
    setLoading(false);
  };

  const runSuite = () => {
    setLoading(true);
    setError(null);
    runBenchmarkApi().then(applyResult, applyError);
  };

  // First run when there is no cached result
  useEffect(() => {
    if (cachedReport) return;
    let alive = true;
    runBenchmarkApi().then(
      (res) => alive && applyResult(res),
      (e) => alive && applyError(e),
    );
    return () => {
      alive = false;
    };
  }, []);

  // Focus management, Escape, focus trap and scroll lock
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (
        e.shiftKey &&
        (active === first || !dialogRef.current.contains(active))
      ) {
        e.preventDefault();
        last.focus();
      } else if (
        !e.shiftKey &&
        (active === last || !dialogRef.current.contains(active))
      ) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  function matches(
    category: string,
    r: BenchmarkSuiteReport["results"][number],
  ) {
    return (
      category === "all" ||
      (category === "control"
        ? r.expected_status === "CONSISTENT_SAT"
        : r.category === category)
    );
  }
  const filtered = data?.results.filter((r) => matches(filterCat, r)) || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="benchmark-title"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-emerald-400"
              aria-hidden
            />
            <div>
              <h2
                id="benchmark-title"
                className="text-base font-bold text-slate-100"
              >
                Verification benchmark
              </h2>
              <p className="hidden sm:block text-xs text-slate-400">
                Geometry, travel times, sensor checks and statement reading
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runSuite}
              disabled={loading}
              className="flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {loading ? "Running Z3..." : "Rerun"}
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close benchmark"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {loading && !data && (
            <div className="py-12 text-center font-mono text-sm text-cyan-300">
              Running benchmark...
            </div>
          )}

          {data && (
            <>
              {/* KPI Strip */}
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3">
                  <div className="text-[11px] text-emerald-300/80">
                    PASS RATE
                  </div>
                  <div className="font-mono text-2xl font-bold text-emerald-300">
                    {data.passed_cases}/{data.total_cases} ({data.accuracy_pct}
                    %)
                  </div>
                </div>
                <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/30 p-3">
                  <div className="text-[11px] text-cyan-300/80">
                    CONTROL FALSE POSITIVES
                  </div>
                  <div className="font-mono text-2xl font-bold text-cyan-300">
                    {data.control_false_positive_rate_pct}%
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3">
                  <div className="text-[11px] text-amber-300/80">
                    CONTRADICTION RECALL
                  </div>
                  <div className="font-mono text-2xl font-bold text-amber-300">
                    {data.contradiction_recall_pct}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-3">
                  <div className="text-[11px] text-slate-400">
                    TOTAL SOLVER RUNTIME
                  </div>
                  <div className="font-mono text-2xl font-bold text-slate-100">
                    {data.total_runtime_ms}ms
                  </div>
                </div>
              </div>

              <p className="text-sm mb-3">
                {data.control_count} consistent control scenes · Offline parser
                fixtures {data.extraction_passed}/{data.extraction_total}
              </p>
              {data.extraction_evaluation && (
                <section className="reading">
                  <h3>How well does the AI read statements?</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>Reader</th>
                        <th>Statements fully correct</th>
                        <th>Claims correct</th>
                        <th>Wrongly tested</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.extraction_evaluation.scores.map((s) => (
                        <tr key={s.model}>
                          <td>{READERS[s.model] ?? s.model}</td>
                          <td>
                            {s.statements_correct}/{s.statements}
                          </td>
                          <td>
                            {s.claims_correct}/{s.claims_expected}
                          </td>
                          <td>{s.wrongly_tested}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p>
                    Recorded {data.extraction_evaluation.recorded_on}.{" "}
                    {data.extraction_evaluation.note} “Wrongly tested” counts
                    claims that should have been recorded only, or not made at
                    all.
                  </p>
                </section>
              )}
              <div className="mb-3 flex flex-wrap gap-1.5">
                {["all", ...new Set(data.results.map((r) => r.category))]
                  .map((val) => {
                    const count = data.results.filter((r) =>
                      matches(val, r),
                    ).length;
                    return [val.replaceAll("_", " ") + " (" + count + ")", val];
                  })
                  .map(([lbl, val]) => (
                    <button
                      key={val}
                      onClick={() => setFilterCat(val)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        filterCat === val
                          ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                          : "border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
              </div>

              {/* Results Table */}
              <div className="overflow-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-xs uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2">ID</th>
                      <th className="px-3 py-2">Scenario</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Proof Detail</th>
                      <th className="px-3 py-2 text-right">Time</th>
                      <th className="px-3 py-2 text-center">Pass</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filtered.map((r) => (
                      <tr
                        key={r.id}
                        className="bg-slate-950/60 hover:bg-slate-900/50"
                      >
                        <td className="px-3 py-2 font-mono text-cyan-300">
                          {r.id}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-200">
                          {r.name}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs text-slate-400">
                          {r.category}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                          {r.detail}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-400">
                          {r.runtime_ms}ms
                        </td>
                        <td className="px-3 py-2 text-center">
                          {r.passed ? (
                            <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-400" />
                          ) : (
                            <XCircle className="mx-auto h-4 w-4 text-rose-400" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
