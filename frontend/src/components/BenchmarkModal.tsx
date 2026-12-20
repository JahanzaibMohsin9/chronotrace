"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Play, ShieldCheck, X, XCircle } from "lucide-react";
import type { BenchmarkSuiteReport } from "@/lib/types";
import { runBenchmarkApi } from "@/lib/api";

interface BenchmarkModalProps {
  open: boolean;
  onClose: () => void;
}

export default function BenchmarkModal({ open, onClose }: BenchmarkModalProps) {
  const [data, setData] = useState<BenchmarkSuiteReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<string>("all");

  const runSuite = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await runBenchmarkApi();
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Benchmark failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !data) {
      void runSuite();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const filtered =
    data?.results.filter((r) => filterCat === "all" || r.category === filterCat) ||
    [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-slate-100">
                25-Case Formal Verification Benchmark Suite
              </h2>
              <p className="text-xs text-slate-400">
                Live execution of Z3 SMT Unsat Cores, Weighted MaxSAT &amp; 3D
                Static/Dynamic Raycasting across consistent controls and physical
                contradictions
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={runSuite}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {loading ? "Running Z3..." : "Re-Run Live"}
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-5 w-5" />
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
              Running 25 Z3 SMT + 3D Raycast Verification Cases...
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
                    {data.passed_cases}/{data.total_cases} ({data.accuracy_pct}%)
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

              {/* Category Filter Pills */}
              <div className="mb-3 flex flex-wrap gap-1.5">
                {[
                  ["all", "All (25)"],
                  ["control", "Consistent Controls (8)"],
                  ["static_optical", "Static 3D Optical (6)"],
                  ["dynamic_optical", "Dynamic Moving Truck (4)"],
                  ["kinematic_z3", "Z3 Navigable Kinematics (5)"],
                  ["maxsat_recovery", "MaxSAT Recovery (2)"],
                ].map(([val, lbl]) => (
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
              <div className="overflow-hidden rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-[10px] uppercase tracking-wider text-slate-400">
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
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-400">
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
