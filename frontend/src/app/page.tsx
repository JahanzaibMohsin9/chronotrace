"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import HeaderBar from "@/components/HeaderBar";
import SceneViewport3D from "@/components/SceneViewport3D";
import TimelineScrubber from "@/components/TimelineScrubber";
import WitnessDrawer from "@/components/WitnessDrawer";
import ProofPanel from "@/components/ProofPanel";
import BenchmarkModal from "@/components/BenchmarkModal";
import {
  analyzeCaseApi,
  fetchCases,
  fetchHealth,
} from "@/lib/api";
import type {
  AnalysisReport,
  Claim,
  ExtractStatementResponse,
  ForensicCase,
  KinematicProof,
  ProviderStatus,
  RayHitProof,
  Vec3,
} from "@/lib/types";

export default function ChronoTraceStudioPage() {
  const [cases, setCases] = useState<ForensicCase[]>([]);
  const [activeCase, setActiveCase] = useState<ForensicCase | null>(null);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(255);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [povClaimId, setPovClaimId] = useState<string | null>(null);
  const [xRayMode, setXRayMode] = useState<boolean>(false);
  const [highlightedKinematic, setHighlightedKinematic] =
    useState<KinematicProof | null>(null);
  const [pinMoveClaimId, setPinMoveClaimId] = useState<string | null>(null);
  const [benchmarkOpen, setBenchmarkOpen] = useState<boolean>(false);

  // Only the most recent analysis request may update the report: older
  // in-flight requests are aborted so a slow response cannot overwrite a newer one.
  const analysisAbortRef = useRef<AbortController | null>(null);
  const analysisTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runAnalysis = useCallback(async (fcase: ForensicCase) => {
    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;
    setAnalyzing(true);
    try {
      const res = await analyzeCaseApi(fcase, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setReport(res);
      setApiError(null);
    } catch (e) {
      if (controller.signal.aborted) return;
      setApiError(e instanceof Error ? e.message : "Analysis request failed");
    } finally {
      if (analysisAbortRef.current === controller) {
        analysisAbortRef.current = null;
        setAnalyzing(false);
      }
    }
  }, []);

  /** Run analysis after `delayMs` of quiet, replacing any pending run. */
  const scheduleAnalysis = useCallback(
    (fcase: ForensicCase, delayMs = 0) => {
      if (analysisTimerRef.current) clearTimeout(analysisTimerRef.current);
      analysisTimerRef.current = null;
      // A pending edit supersedes whatever is already in flight.
      analysisAbortRef.current?.abort();
      analysisAbortRef.current = null;
      if (delayMs <= 0) {
        void runAnalysis(fcase);
        return;
      }
      setAnalyzing(true);
      analysisTimerRef.current = setTimeout(() => {
        analysisTimerRef.current = null;
        void runAnalysis(fcase);
      }, delayMs);
    },
    [runAnalysis]
  );

  useEffect(
    () => () => {
      if (analysisTimerRef.current) clearTimeout(analysisTimerRef.current);
      analysisAbortRef.current?.abort();
    },
    []
  );

  // Boot: load all 3 flagship cases + health status
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [loadedCases, health] = await Promise.all([
          fetchCases(),
          fetchHealth(),
        ]);
        if (!alive) return;
        setCases(loadedCases);
        setProviderStatus(health.providers);
        if (loadedCases.length > 0) {
          const initial = loadedCases[0];
          setActiveCase(initial);
          // Start Harbor Street at the iconic 20:14:15 moving-truck moment!
          setCurrentTimeSec(
            initial.id === "harbor-street-hit-and-run" ? 255 : 10
          );
          await runAnalysis(initial);
        }
      } catch (e) {
        if (!alive) return;
        setApiError(
          e instanceof Error
            ? e.message
            : "Could not reach ChronoTrace backend API on http://127.0.0.1:8000"
        );
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [runAnalysis]);

  // Smooth timeline playback loop
  const lastFrameRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPlaying || !activeCase) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (now: number) => {
      if (lastFrameRef.current !== null) {
        const dt = (now - lastFrameRef.current) / 1000;
        setCurrentTimeSec((prev) => {
          const next = prev + dt * playbackSpeed * 2.5;
          if (next >= activeCase.duration_sec) {
            setIsPlaying(false);
            return activeCase.duration_sec;
          }
          return next;
        });
      }
      lastFrameRef.current = now;
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, activeCase]);

  const handleSelectCase = (caseId: string) => {
    const found = cases.find((c) => c.id === caseId);
    if (!found) return;
    // Clone clean copy so edits don't mutate preset bank
    const fresh: ForensicCase = JSON.parse(JSON.stringify(found));
    setActiveCase(fresh);
    setPovClaimId(null);
    setXRayMode(false);
    setHighlightedKinematic(null);
    setPinMoveClaimId(null);
    setIsPlaying(false);
    setCurrentTimeSec(
      fresh.id === "harbor-street-hit-and-run"
        ? 255
        : fresh.id === "meridian-gallery-vault"
        ? 10
        : 0
    );
    scheduleAnalysis(fresh);
  };

  const handleUpdateClaim = (claimId: string, patch: Partial<Claim>) => {
    if (!activeCase) return;
    const updated: ForensicCase = {
      ...activeCase,
      claims: activeCase.claims.map((c) =>
        c.id === claimId ? { ...c, ...patch } : c
      ),
    };
    setActiveCase(updated);
    // Slider drags fire many updates: wait for a pause before re-solving.
    scheduleAnalysis(updated, "uncertainty_sec" in patch ? 200 : 0);
  };

  const handleAddExtracted = (res: ExtractStatementResponse) => {
    if (!activeCase) return;
    const updated: ForensicCase = {
      ...activeCase,
      documents: [res.document, ...activeCase.documents],
      claims: [...res.extracted_claims, ...activeCase.claims],
    };
    setActiveCase(updated);
    if (res.extracted_claims.length > 0) {
      setCurrentTimeSec(res.extracted_claims[0].t_center_sec);
    }
    scheduleAnalysis(updated);
  };

  const handleRepositionWitnessPin = (claimId: string, pos: Vec3) => {
    setPinMoveClaimId(null);
    handleUpdateClaim(claimId, { observer_pos_override: pos });
  };

  const handleEnterPov = (proof: RayHitProof) => {
    setCurrentTimeSec(proof.t_eval_sec);
    setPovClaimId(proof.claim_id);
  };

  const handleExportDossier = () => {
    if (!activeCase || !report) return;
    const bundle = {
      exported_at: new Date().toISOString(),
      tool: "ChronoTrace Formal Forensic Proof Dossier",
      case_id: activeCase.id,
      case_title: activeCase.title,
      report,
      claims: activeCase.claims,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chronotrace-proof-${activeCase.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#04070f] font-mono text-sm text-cyan-300">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
        Initializing ChronoTrace 3D Engine &amp; Z3 Formal Solver...
      </div>
    );
  }

  if (!activeCase) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#04070f] p-6">
        <div className="max-w-lg rounded-2xl border border-rose-500/50 bg-rose-950/30 p-6 text-sm text-rose-200">
          <h2 className="mb-2 text-base font-bold">
            Backend API Unreachable
          </h2>
          <p className="mb-3 text-xs text-rose-100/80">{apiError}</p>
          <p className="font-mono text-xs text-slate-300">
            Start FastAPI backend: <code>uvicorn app.main:app --port 8000</code>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#04070f] lg:h-screen lg:overflow-hidden">
      <HeaderBar
        cases={cases}
        activeCaseId={activeCase.id}
        onSelectCase={handleSelectCase}
        providerStatus={providerStatus}
        onOpenBenchmark={() => setBenchmarkOpen(true)}
        onExportDossier={handleExportDossier}
      />

      {apiError && (
        <div className="border-b border-rose-500/40 bg-rose-950/60 px-4 py-1.5 font-mono text-xs text-rose-200">
          ⚠ {apiError}
        </div>
      )}

      {/* Case Briefing Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 bg-slate-950/70 px-4 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-cyan-300">
            {activeCase.subtitle}
          </span>
          <span className="hidden text-slate-500 lg:inline">·</span>
          <span className="hidden text-slate-400 lg:inline">
            {activeCase.summary}
          </span>
        </div>
      </div>

      {/* Main 3-Column Studio Workspace */}
      {/* Phones: scene, proofs, evidence stacked and the page scrolls.
          Tablets: scene full width, then proofs and evidence side by side.
          Desktop: three fixed-height columns. */}
      <main className="grid flex-1 grid-cols-1 gap-3 p-3 md:grid-cols-2 lg:min-h-0 lg:grid-cols-12">
        {/* Left: Evidence & Live Witness Extractor (3 cols) */}
        <section className="order-3 h-[75vh] min-h-[360px] md:order-none md:h-[70vh] lg:order-none lg:col-span-3 lg:h-auto lg:min-h-0">
          <WitnessDrawer
            caseData={activeCase}
            report={report}
            onUpdateClaim={handleUpdateClaim}
            onAddExtracted={handleAddExtracted}
            pinMoveClaimId={pinMoveClaimId}
            onStartPinMove={(id) =>
              setPinMoveClaimId((cur) => (cur === id ? null : id))
            }
            onJumpToTime={(t) => {
              setIsPlaying(false);
              setCurrentTimeSec(t);
            }}
          />
        </section>

        {/* Center: Interactive 3D Viewport + Timeline Scrubber (6 cols) */}
        <section className="order-1 flex flex-col gap-2.5 md:order-first md:col-span-2 lg:order-none lg:col-span-6 lg:min-h-0">
          <div className="h-[55vh] min-h-[300px] lg:h-auto lg:min-h-0 lg:flex-1">
            <SceneViewport3D
              caseData={activeCase}
              report={report}
              currentTimeSec={currentTimeSec}
              povClaimId={povClaimId}
              onExitPov={() => setPovClaimId(null)}
              xRayMode={xRayMode}
              onToggleXRay={() => setXRayMode((v) => !v)}
              highlightedKinematic={highlightedKinematic}
              pinMoveClaimId={pinMoveClaimId}
              onRepositionWitnessPin={handleRepositionWitnessPin}
              onCancelPinMove={() => setPinMoveClaimId(null)}
            />
          </div>

          <TimelineScrubber
            caseData={activeCase}
            report={report}
            currentTimeSec={currentTimeSec}
            onChangeTime={(t) => {
              setIsPlaying(false);
              setCurrentTimeSec(t);
            }}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            playbackSpeed={playbackSpeed}
            onCycleSpeed={() =>
              setPlaybackSpeed((s) => (s === 0.5 ? 1 : s === 1 ? 2 : 0.5))
            }
          />
        </section>

        {/* Right: 3-Pass Z3 Formal Proof & Credibility Inspector (3 cols) */}
        <section className="order-2 h-[75vh] min-h-[360px] md:order-none md:h-[70vh] lg:order-none lg:col-span-3 lg:h-auto lg:min-h-0">
          <ProofPanel
            caseData={activeCase}
            report={report}
            analyzing={analyzing}
            povClaimId={povClaimId}
            onEnterPov={handleEnterPov}
            highlightedKinematic={highlightedKinematic}
            onSelectKinematic={setHighlightedKinematic}
          />
        </section>
      </main>

      {benchmarkOpen && (
        <BenchmarkModal onClose={() => setBenchmarkOpen(false)} />
      )}
    </div>
  );
}
