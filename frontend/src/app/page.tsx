"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { exhibit, type Views } from "@/lib/exhibit";
import SceneBuilder, { place, type Placement } from "@/components/SceneBuilder";
import { Blocks, Clapperboard, Undo2 } from "lucide-react";
import Briefing, { briefing } from "@/components/Briefing";
import Welcome from "@/components/Welcome";
import HeaderBar from "@/components/HeaderBar";
import SceneViewport3D from "@/components/SceneViewport3D";
import TimelineScrubber from "@/components/TimelineScrubber";
import WitnessDrawer from "@/components/WitnessDrawer";
import ProofPanel from "@/components/ProofPanel";
import BenchmarkModal from "@/components/BenchmarkModal";
import { analyzeCaseApi, fetchCases } from "@/lib/api";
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
  const [builder, setBuilder] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [history, setHistory] = useState<ForensicCase[]>([]);
  const [trialRoute, setTrialRoute] = useState<KinematicProof | null>(null);
  const [original, setOriginal] = useState<ForensicCase | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const directing = tour !== null;
  useEffect(() => {
    if (!directing) return;
    let start = 0,
      frame = 0;
    function step(now: number) {
      if (!start) start = now;
      const elapsed = (now - start) / 1000;
      if (elapsed >= 35) {
        setTour(null);
        return;
      }
      setTour(elapsed);
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [directing]);
  const [left, setLeft] = useState(false);
  const [composeOnOpen, setComposeOnOpen] = useState(false);
  const [showRight, setRight] = useState<boolean | null>(null);
  const right = showRight ?? true;
  function toggle(side: boolean) {
    setComposeOnOpen(false);
    setTour(null);
    setBuilder(false);
    setPlacement(null);
    if (side) {
      setLeft(!left);
      if (!left) setRight(false);
    } else {
      setRight(
        showRight === null ? matchMedia("(max-width: 960px)").matches : !right,
      );
      setLeft(false);
    }
  }
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [printError, setPrintError] = useState("");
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

  function startTour() {
    setTour(0);
    setPlacement(null);
    setPinMoveClaimId(null);
    setBuilder(false);
    setIsPlaying(false);
    setLeft(false);
    setRight(false);
    setPovClaimId(null);
    setHighlightedKinematic(null);
  }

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
      setHighlightedKinematic(
        (k) =>
          res.kinematic_contradictions.find(
            (p) => p.contradiction_id === k?.contradiction_id,
          ) ?? null,
      );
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
    [runAnalysis],
  );

  useEffect(
    () => () => {
      if (analysisTimerRef.current) clearTimeout(analysisTimerRef.current);
      analysisAbortRef.current?.abort();
    },
    [],
  );

  // Keep the local workspace intact during a cold start or a dropped connection.
  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    async function connect() {
      try {
        const loaded = await fetchCases(AbortSignal.timeout(12000));
        if (!alive) return;
        if (!loaded.length) throw Error("No cases");
        setCases(loaded);
        setApiError(null);
        setActiveCase(loaded[0]);
        setCurrentTimeSec(loaded[0].initial_time);
        setLoading(false);
        await runAnalysis(loaded[0]);
      } catch {
        if (!alive) return;
        setLoading(false);
        setApiError(
          "The analysis server may be starting. Reconnecting automatically…",
        );
        retry = setTimeout(connect, Math.min(10000, 2000 * ++attempts));
      }
    }
    void connect();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [runAnalysis]);
  useEffect(() => {
    if (!activeCase || !apiError || analyzing) return;
    const timer = setTimeout(() => scheduleAnalysis(activeCase), 6000);
    return () => clearTimeout(timer);
  }, [activeCase, apiError, analyzing, scheduleAnalysis]);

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
    const resetTime = () => {
      lastFrameRef.current = null;
    };
    document.addEventListener("visibilitychange", resetTime);
    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", resetTime);
    };
  }, [isPlaying, playbackSpeed, activeCase]);

  const handleSelectCase = (caseId: string) => {
    const found = cases.find((c) => c.id === caseId);
    if (!found) return;
    // Clone clean copy so edits don't mutate preset bank
    const fresh: ForensicCase = JSON.parse(JSON.stringify(found));
    setBuilder(false);
    setHistory([]);
    setPlacement(null);
    setTrialRoute(null);
    setOriginal(null);
    setTour(null);
    setActiveCase(fresh);
    setReport(null);
    setPovClaimId(null);
    setXRayMode(false);
    setHighlightedKinematic(null);
    setPinMoveClaimId(null);
    setIsPlaying(false);
    setCurrentTimeSec(fresh.initial_time);
    scheduleAnalysis(fresh);
  };

  const handleUpdateClaim = (claimId: string, patch: Partial<Claim>) => {
    setTour(null);
    if (!activeCase) return;
    const updated: ForensicCase = {
      ...activeCase,
      claims: activeCase.claims.map((c) =>
        c.id === claimId ? { ...c, ...patch } : c,
      ),
    };
    setActiveCase(updated);
    // Slider drags fire many updates: wait for a pause before re-solving.
    scheduleAnalysis(updated, "enabled" in patch ? 0 : 200);
  };

  function simulate(ids: string[], speed = 0, drift = 0, time?: number) {
    if (!activeCase) return;
    setTour(null);
    setOriginal(original ?? activeCase);
    const updated = {
      ...activeCase,
      claims: activeCase.claims.map((q) =>
        !ids.includes(q.id)
          ? q
          : speed
            ? { ...q, max_speed_override_mps: speed }
            : drift
              ? { ...q, uncertainty_sec: q.uncertainty_sec + drift }
              : { ...q, t_center_sec: time! },
      ),
    };
    setActiveCase(updated);
    scheduleAnalysis(updated);
    setIsPlaying(false);
    setPovClaimId(time !== undefined ? ids[0] : null);
    const k = report?.kinematic_contradictions.find(
      (k) =>
        ids.length === k.claim_ids.length &&
        ids.every((id) => k.claim_ids.includes(id)),
    );
    setHighlightedKinematic(null);
    setTrialRoute(
      k
        ? {
            ...k,
            max_speed_mps: speed || k.max_speed_mps,
            t1_interval: [k.t1_interval[0] - drift, k.t1_interval[1] + drift],
            t2_interval: [k.t2_interval[0] - drift, k.t2_interval[1] + drift],
          }
        : null,
    );
    setCurrentTimeSec(
      time ?? (k ? (k.t1_interval[0] + k.t2_interval[1]) / 2 : 0),
    );
  }

  const handleAddExtracted = (
    res: ExtractStatementResponse,
    solved: AnalysisReport,
  ) => {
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
    if (analysisTimerRef.current) clearTimeout(analysisTimerRef.current);
    analysisAbortRef.current?.abort();
    setReport(solved);
    setApiError(null);
    setHighlightedKinematic(null);
    setAnalyzing(false);
  };

  const handleRepositionWitnessPin = (claimId: string, pos: Vec3) => {
    if (placement && activeCase) {
      const next = place(activeCase, placement, pos, currentTimeSec);
      setHistory((h) => [...h, activeCase]);
      setActiveCase(next);
      scheduleAnalysis(next, 200);
      setPlacement(null);
      return;
    }
    setPinMoveClaimId(null);
    const camera = activeCase?.claims.find((q) => q.id === claimId)?.camera;
    handleUpdateClaim(
      claimId,
      camera
        ? { camera: { ...camera, position: { ...pos, y: camera.position.y } } }
        : { observer_pos_override: pos },
    );
  };

  const handleEnterPov = (proof: RayHitProof) => {
    setCurrentTimeSec(proof.t_eval_sec);
    setHighlightedKinematic(null);
    setIsPlaying(false);
    setPovClaimId(proof.claim_id);
    setRight(false);
  };

  const captureRef = useRef<() => Views>(null);
  const handleExportDossier = () => {
    if (!activeCase || !report || !captureRef.current || analyzing || apiError)
      return;
    try {
      setPrintError("");
      exhibit(activeCase, report, captureRef.current, !!original);
    } catch (e) {
      setPrintError(String(e));
    }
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
            Connecting to ChronoTrace
          </h2>
          <p className="mb-3 text-xs text-rose-100/80">{apiError}</p>
          <p className="font-mono text-xs text-slate-300">
            <button
              className="studio-btn glass"
              onClick={() => window.location.reload()}
            >
              Retry now
            </button>
          </p>
        </div>
      </div>
    );
  }

  const shot =
    report && tour !== null ? briefing(activeCase, report, tour) : null;
  const replayTime = shot?.time ?? currentTimeSec;
  return (
    <div className="studio">
      <HeaderBar
        cases={cases}
        activeCaseId={activeCase.id}
        onSelectCase={handleSelectCase}
        left={left}
        right={right}
        toggle={toggle}
        onOpenBenchmark={() => setBenchmarkOpen(true)}
        onExportDossier={
          analyzing || apiError ? undefined : handleExportDossier
        }
      />

      {printError && (
        <button onClick={() => setPrintError("")}>
          {printError} · Dismiss
        </button>
      )}
      {apiError && (
        <div className="border-b border-rose-500/40 bg-rose-950/60 px-4 py-1.5 font-mono text-xs text-rose-200">
          Analysis unavailable · {apiError.slice(0, 120)} · Reconnecting…{" "}
          <button
            className="underline"
            onClick={() => scheduleAnalysis(activeCase)}
          >
            Retry now
          </button>
        </div>
      )}

      <main className="workspace">
        {builder && (
          <SceneBuilder
            close={() => setBuilder(false)}
            begin={(kind) => {
              setBuilder(false);
              setPlacement(kind);
              setPovClaimId(null);
              setIsPlaying(false);
            }}
            load={(c) => {
              setCases((all) => [...all.filter((a) => a.id !== c.id), c]);
              setActiveCase(c);
              setReport(null);
              setPovClaimId(null);
              setHighlightedKinematic(null);
              setXRayMode(false);
              setTrialRoute(null);
              setOriginal(null);
              setBuilder(false);
              setHistory([]);
              setCurrentTimeSec(c.initial_time);
              scheduleAnalysis(c);
            }}
            undo={
              history.length
                ? () => {
                    const c = history[history.length - 1];
                    setHistory(history.slice(0, -1));
                    setActiveCase(c);
                    scheduleAnalysis(c);
                  }
                : undefined
            }
          />
        )}
        {activeCase.attribution && (
          <a
            className="attribution"
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
          >
            {activeCase.attribution}
          </a>
        )}
        {/* The Evidence drawer covers this corner, so hide these while it is open. */}
        <div className="actions" hidden={left}>
          {!directing && (
            <button
              className="glass studio-btn"
              title="Scene builder"
              onClick={() => {
                setLeft(false);
                setRight(false);
                setBuilder(true);
                setPlacement(null);
                setPinMoveClaimId(null);
                setIsPlaying(false);
              }}
            >
              <Blocks />
              Scene
            </button>
          )}
          {(directing || (report && !analyzing && !apiError)) && (
            <button
              className="glass studio-btn"
              title="Director mode"
              onClick={() => (directing ? setTour(null) : startTour())}
            >
              <Clapperboard />
              {directing ? "End briefing" : "Director"}
              {directing && "  ×"}
            </button>
          )}
          {original && !directing && (
            <button
              className="glass studio-btn"
              onClick={() => {
                setActiveCase(original);
                scheduleAnalysis(original);
                setTrialRoute(null);
                setOriginal(null);
                setPovClaimId(null);
              }}
            >
              <Undo2 />
              End simulation
            </button>
          )}
        </div>
        {shot && tour !== null && <Briefing shot={shot} t={tour} />}
        <Welcome
          ready={!!report && !analyzing && !apiError}
          onTour={startTour}
          onAddStatement={() => {
            setTour(null);
            setBuilder(false);
            setRight(false);
            setComposeOnOpen(true);
            setLeft(true);
          }}
        />
        <SceneViewport3D
          tourFocus={shot?.focus}
          captureRef={captureRef}
          tour={tour}
          caseData={activeCase}
          report={report}
          currentTimeSec={replayTime}
          povClaimId={shot?.act === 2 ? (shot.focus ?? null) : povClaimId}
          onView={(id) => {
            setRight(false);
            setPovClaimId(id);
          }}
          onExitPov={() => {
            setPovClaimId(null);
            setHighlightedKinematic(null);
            setTour(null);
          }}
          xRayMode={shot?.xray ?? xRayMode}
          onToggleXRay={() => setXRayMode((v) => !v)}
          highlightedKinematic={
            shot ? (shot.route ?? null) : (trialRoute ?? highlightedKinematic)
          }
          pinMoveClaimId={placement ?? pinMoveClaimId}
          onRepositionWitnessPin={handleRepositionWitnessPin}
          onCancelPinMove={() => {
            setPinMoveClaimId(null);
            setPlacement(null);
          }}
        />
        {left && (
          <aside className="left glass">
            <WitnessDrawer
              key={activeCase.id}
              analyzing={analyzing}
              onLog={(c) => {
                setActiveCase(c);
                scheduleAnalysis(c);
              }}
              caseData={activeCase}
              report={report}
              onUpdateClaim={handleUpdateClaim}
              onAddExtracted={handleAddExtracted}
              pinMoveClaimId={pinMoveClaimId}
              onStartPinMove={(id) => {
                setLeft(false);
                setPovClaimId(null);
                setPinMoveClaimId((cur) => (cur === id ? null : id));
              }}
              startComposing={composeOnOpen}
              onJumpToTime={(t) => {
                setIsPlaying(false);
                setCurrentTimeSec(t);
              }}
            />
          </aside>
        )}
        {right && (
          <aside
            className={showRight === null ? "right glass auto" : "right glass"}
          >
            <ProofPanel
              simulate={simulate}
              caseData={activeCase}
              report={report}
              analyzing={analyzing}
              povClaimId={povClaimId}
              onEnterPov={handleEnterPov}
              highlightedKinematic={highlightedKinematic}
              onSelectKinematic={(k) => {
                setHighlightedKinematic(k);
                if (k) {
                  setPovClaimId(null);
                  setCurrentTimeSec((k.t1_interval[0] + k.t2_interval[1]) / 2);
                  setIsPlaying(false);
                  setRight(false);
                }
              }}
            />
          </aside>
        )}
      </main>
      <TimelineScrubber
        onUpdate={handleUpdateClaim}
        caseData={activeCase}
        report={report}
        currentTimeSec={replayTime}
        onChangeTime={(t) => {
          setTour(null);
          setIsPlaying(false);
          setCurrentTimeSec(t);
        }}
        isPlaying={isPlaying}
        onTogglePlay={() => {
          setTour(null);
          if (currentTimeSec >= activeCase.duration_sec) setCurrentTimeSec(0);
          setIsPlaying(!isPlaying);
        }}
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
