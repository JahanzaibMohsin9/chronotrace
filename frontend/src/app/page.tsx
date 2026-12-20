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

} from "@/lib/api";
import type {
  AnalysisReport,
  Claim,
  ExtractStatementResponse,
  ForensicCase,
  KinematicProof,

  RayHitProof,
  Vec3,
} from "@/lib/types";

export default function ChronoTraceStudioPage() {
  const [cases, setCases] = useState<ForensicCase[]>([]);
  const [activeCase, setActiveCase] = useState<ForensicCase | null>(null);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [left,setLeft]=useState(false)
  const [showRight,setRight]=useState<boolean|null>(null)
  const right=showRight??true
  function toggle(side:boolean){
    if(side){setLeft(!left);if(!left)setRight(false)}
    else{setRight(showRight===null?matchMedia('(max-width: 960px)').matches:!right);setLeft(false)}
  }
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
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
      setReport(res);setHighlightedKinematic(k=>res.kinematic_contradictions.find(p=>p.contradiction_id===k?.contradiction_id)??null);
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
        const loadedCases = await fetchCases()
        if (!alive) return
        setCases(loadedCases)
        if (loadedCases.length > 0) {
          const initial = loadedCases[0];
          setActiveCase(initial);

          setCurrentTimeSec(
            initial.initial_time
          );
          await runAnalysis(initial);
        }
      } catch (e) {
        if (!alive) return;
        setApiError(
          e instanceof Error
            ? e.message
            : "Could not reach ChronoTrace backend API on http://127.0.0.1:8010"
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
      if (lastFrameRef.current !== null && !document.hidden) {
        const dt = (now - lastFrameRef.current) / 1000;
        setCurrentTimeSec((prev) => {
          const next = prev + dt * playbackSpeed;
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
    const resetTime=()=>{lastFrameRef.current=null}
    document.addEventListener("visibilitychange",resetTime)
    rafId = requestAnimationFrame(step);
    return () => {cancelAnimationFrame(rafId);document.removeEventListener("visibilitychange",resetTime)}
  }, [isPlaying, playbackSpeed, activeCase]);

  const handleSelectCase = (caseId: string) => {
    const found = cases.find((c) => c.id === caseId);
    if (!found) return;
    // Clone clean copy so edits don't mutate preset bank
    const fresh: ForensicCase = JSON.parse(JSON.stringify(found));
    setActiveCase(fresh);setReport(null);
    setPovClaimId(null);
    setXRayMode(false);
    setHighlightedKinematic(null);
    setPinMoveClaimId(null);
    setIsPlaying(false);
    setCurrentTimeSec(
      fresh.initial_time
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
    scheduleAnalysis(updated, "uncertainty_sec" in patch || "t_center_sec" in patch ? 200 : 0);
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
    setIsPlaying(false);setPovClaimId(proof.claim_id);setRight(false);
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
            Start FastAPI backend: <code>uvicorn app.main:app --port 8010</code>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="studio">
      <HeaderBar
        cases={cases}
        activeCaseId={activeCase.id}
        onSelectCase={handleSelectCase}
        left={left} right={right} toggle={toggle}
        onOpenBenchmark={() => setBenchmarkOpen(true)}
        onExportDossier={handleExportDossier}
      />

      {apiError && (
        <div className="border-b border-rose-500/40 bg-rose-950/60 px-4 py-1.5 font-mono text-xs text-rose-200">
          ⚠ {apiError}
        </div>
      )}

      <main className="workspace">
        <SceneViewport3D
              caseData={activeCase}
              report={report}
              currentTimeSec={currentTimeSec}
              povClaimId={povClaimId}
              onView={setPovClaimId} onExitPov={() => setPovClaimId(null)}
              xRayMode={xRayMode}
              onToggleXRay={() => setXRayMode((v) => !v)}
              highlightedKinematic={highlightedKinematic}
              pinMoveClaimId={pinMoveClaimId}
              onRepositionWitnessPin={handleRepositionWitnessPin}
              onCancelPinMove={() => setPinMoveClaimId(null)}
            />
        {left&&<aside className="left glass"><WitnessDrawer
            caseData={activeCase}
            report={report}
            onUpdateClaim={handleUpdateClaim}
            onAddExtracted={handleAddExtracted}
            pinMoveClaimId={pinMoveClaimId}
            onStartPinMove={(id) => {setLeft(false);setPovClaimId(null);
              setPinMoveClaimId((cur) => (cur === id ? null : id))}
            }
            onJumpToTime={(t) => {
              setIsPlaying(false);
              setCurrentTimeSec(t);
            }}
          /></aside>}
        {right&&<aside className={showRight===null?"right glass auto":"right glass"}><ProofPanel
            caseData={activeCase}
            report={report}
            analyzing={analyzing}
            povClaimId={povClaimId}
            onEnterPov={handleEnterPov}
            highlightedKinematic={highlightedKinematic}
            onSelectKinematic={k=>{setHighlightedKinematic(k);if(k){setPovClaimId(null);setCurrentTimeSec((k.t1_interval[0]+k.t2_interval[1])/2);setIsPlaying(false);setRight(false)}}}
          /></aside>}
      </main>
      <TimelineScrubber onUpdate={handleUpdateClaim}
            caseData={activeCase}
            report={report}
            currentTimeSec={currentTimeSec}
            onChangeTime={(t) => {
              setIsPlaying(false);
              setCurrentTimeSec(t);
            }}
            isPlaying={isPlaying}
            onTogglePlay={() => {if(currentTimeSec>=activeCase.duration_sec)setCurrentTimeSec(0); setIsPlaying(!isPlaying)}}
            playbackSpeed={playbackSpeed}
            onCycleSpeed={() =>
              setPlaybackSpeed((s) => (s === 0.5 ? 1 : s === 1 ? 2 : 0.5))
            }
          />
      {benchmarkOpen && (
        <BenchmarkModal onClose={() => setBenchmarkOpen(false)} />
      )}
    </div>
  );
}
