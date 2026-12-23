"use client";

import { dictate, ingestLog } from "@/lib/intake";
import React, { useState, useEffect, useRef } from "react";
import {
  Camera,
  CheckCircle2,
  FileText,
  MapPin,
  PlusCircle,
  Quote,
  Sliders,
  Sparkles,
  Upload,
} from "lucide-react";
import ClaimReview from "@/components/ClaimReview";
import { REASONS, confirmed, editClaim } from "@/lib/review";
import type {
  AnalysisReport,
  Claim,
  ExtractStatementResponse,
  ForensicCase,
} from "@/lib/types";
import {
  MAX_STATEMENT_CHARS,
  MAX_UPLOAD_BYTES,
  type Stage,
  extractStatementApi,
  formatCaseTime,
} from "@/lib/api";

interface WitnessDrawerProps {
  onLog: (c: ForensicCase) => void;
  analyzing: boolean;
  caseData: ForensicCase;
  report: AnalysisReport | null;
  onUpdateClaim: (claimId: string, patch: Partial<Claim>) => void;
  onAddExtracted: (res: ExtractStatementResponse) => void;
  pinMoveClaimId: string | null;
  onStartPinMove: (claimId: string) => void;
  onJumpToTime: (t: number) => void;
  // Opens the statement composer on mount, e.g. from the welcome card.
  startComposing?: boolean;
}

function renderHighlightedText(raw: string, quote: string): React.ReactNode {
  if (!quote) return raw;
  const idx = raw.toLowerCase().indexOf(quote.toLowerCase());
  if (idx === -1) return raw;
  const before = raw.slice(0, idx);
  const match = raw.slice(idx, idx + quote.length);
  const after = raw.slice(idx + quote.length);
  return (
    <>
      {before}
      <mark className="rounded bg-cyan-500/25 px-0.5 text-cyan-100 underline decoration-cyan-400/70 underline-offset-2">
        {match}
      </mark>
      {after}
    </>
  );
}

export default function WitnessDrawer({
  caseData,
  onLog,
  analyzing,
  report,
  onUpdateClaim,
  onAddExtracted,
  pinMoveClaimId,
  onStartPinMove,
  onJumpToTime,
  startComposing = false,
}: WitnessDrawerProps) {
  const [composerOpen, setComposerOpen] = useState(startComposing);
  const [authorName, setAuthorName] = useState("New witness");
  const [sourceType, setSourceType] = useState<
    "witness" | "suspect" | "sensor"
  >("witness");
  const [statementText, setStatementText] = useState("");
  const [provider, setProvider] = useState<
    "auto" | "openai" | "deepseek" | "offline"
  >("auto");
  const [batch, setBatch] = useState(false);
  const [trace, setTrace] = useState<Stage[]>([]);
  const [logStatus, setLogStatus] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [caseData]);
  const actor =
    caseData.actors.find((a) => a.role === "suspect") ?? caseData.actors[0];
  const site = caseData.landmarks[0];
  const sample =
    actor && site
      ? [
          "source_type,actor_id,t,landmark_id,x,z",
          `gps,${actor.id},0,,${site.position.x},${site.position.z}`,
          `keycard,${actor.id},${Math.min(5, caseData.duration_sec)},${(caseData.landmarks[1] ?? site).id},,`,
        ].join("\n")
      : "";
  function importLog(raw: string) {
    setLogStatus("");
    try {
      const updated = ingestLog(caseData, raw);
      setErrMsg(null);
      setLogStatus(
        `${updated.claims.length - caseData.claims.length} records added`,
      );
      onLog(updated);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Check log format.");
    }
  }
  async function readLog(file?: File) {
    if (!file) return;
    try {
      importLog(await file.text());
    } catch {
      setErrMsg("Could not read this file.");
    }
  }
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [lastMeta, setLastMeta] = useState<{
    provider: string;
    model: string;
    cost: number;
    latency: number;
    count: number;
    notes: string[];
  } | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtractStatementResponse | null>(null);
  const [accepted, setAccepted] = useState(false);

  const mcsSet = new Set(report?.maxsat.minimal_correction_set || []);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrMsg("The photo is larger than 6 MB. Use a smaller image.");
      e.target.value = "";
      return;
    }
    setImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExtract = async () => {
    if (!statementText.trim() && !imageBase64) return;
    if (
      imageBase64 &&
      !statementText.trim() &&
      provider !== "openai" &&
      provider !== "auto"
    ) {
      setErrMsg(
        "For photo transcription select OpenAI or Auto. For offline analysis, type the text in the note.",
      );
      return;
    }
    setExtracting(true);
    setErrMsg(null);
    try {
      setTrace([]);
      setLastMeta(null);
      setDraft(null);
      setAccepted(false);
      const controller = new AbortController();
      pending.current = controller;
      const res = await extractStatementApi(
        {
          caseData,
          authorName: authorName.trim() || "New Witness",
          sourceType,
          statementText,
          imageBase64,
          preferredProvider: provider,
        },
        (s) => setTrace((prev) => [...prev, s]),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (
        imageBase64 &&
        res.provider_used !== "openai" &&
        !statementText.trim()
      ) {
        setErrMsg(
          "Vision unavailable. Enter the note as text to analyze it locally.",
        );
        return;
      }
      setLastMeta({
        provider: res.provider_used,
        model: res.model_used,
        cost: res.estimated_cost_usd,
        latency: res.latency_ms,
        count: res.extracted_claims.length,
        notes: res.ambiguity_notes,
      });
      setDraft(res);
    } catch (e) {
      const stopped = pending.current?.signal;
      if (stopped?.aborted) setTrace([]);
      setErrMsg(
        stopped?.aborted
          ? stopped.reason === "cancelled"
            ? null
            : "Scene changed. Retry with the current evidence."
          : e instanceof Error
            ? e.message
            : "Extraction failed",
      );
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div className="evidence flex h-full flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950/90">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Evidence &amp; Claims ({caseData.claims.length})
          </h2>
        </div>
        <button
          onClick={() => setComposerOpen((v) => !v)}
          className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
            composerOpen
              ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
              : "border-cyan-500/50 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Add evidence
        </button>
      </div>

      {/* Live Neuro-Symbolic Statement Composer */}
      {composerOpen && (
        <div
          className={`${draft ? "flex-1" : "max-h-[80%] shrink-0"} overflow-auto border-b border-slate-800 bg-slate-900/75 p-3 text-xs`}
        >
          <nav className="intake-tabs" hidden={!!draft}>
            <button
              aria-pressed={!batch}
              disabled={extracting}
              onClick={() => {
                setBatch(false);
                setErrMsg(null);
              }}
            >
              <Sparkles size={14} /> Statement
            </button>
            <button
              aria-pressed={batch}
              disabled={extracting}
              onClick={() => {
                setBatch(true);
                setErrMsg(null);
              }}
            >
              Batch Import
            </button>
          </nav>
          {errMsg && <div role="alert">{errMsg}</div>}
          {batch ? (
            <div className="batch">
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void readLog(e.dataTransfer.files[0]);
                }}
              >
                <Upload size={19} /> Drop CSV or JSON, or browse
                <input
                  type="file"
                  className="sr-only"
                  accept=".csv,.json"
                  onChange={(e) => {
                    void readLog(e.currentTarget.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <button
                className="studio-btn"
                disabled={!sample || analyzing}
                onClick={() => importLog(sample)}
              >
                Load Sample GPS + Keycard CSV
              </button>
              {!sample && (
                <p>Place a subject and landmark to enable sample records.</p>
              )}
              {logStatus && (
                <p className="good" role="status">
                  {logStatus} · {analyzing ? "Checking…" : "Imported"}
                </p>
              )}
              <details>
                <summary>Log format and scene IDs</summary>
                <pre>{sample || "source_type,actor_id,t,landmark_id,x,z"}</pre>
                <p>
                  Use case seconds and local metres. JSON accepts an array of
                  records with the same fields.
                </p>
                {[...caseData.actors, ...caseData.landmarks].map((a) => (
                  <p key={a.name + a.id}>
                    {a.name} · {a.id}
                  </p>
                ))}
              </details>
            </div>
          ) : (
            <>
              {/* The form steps aside while a statement is read and checked. */}
              <div hidden={!!draft || extracting}>
                <div className="mb-2 flex items-center justify-between">
                  <select
                    aria-label="Extraction provider"
                    value={provider}
                    onChange={(e) =>
                      setProvider(
                        e.target.value as
                          "auto" | "openai" | "deepseek" | "offline",
                      )
                    }
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-xs text-slate-300"
                  >
                    <option value="auto">
                      Auto (gpt-6-luna → DeepSeek → Offline)
                    </option>
                    <option value="openai">
                      OpenAI gpt-6-luna (Vision+JSON)
                    </option>
                    <option value="deepseek">Fast · DeepSeek Flash</option>
                    <option value="offline">Offline Deterministic ($0)</option>
                  </select>
                </div>

                <div className="mb-2 grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Witness Name"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <select
                    value={sourceType}
                    onChange={(e) =>
                      setSourceType(
                        e.target.value as "witness" | "suspect" | "sensor",
                      )
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="witness">Eyewitness</option>
                    <option value="suspect">Suspect Alibi</option>
                    <option value="sensor">Hard Sensor / GPS</option>
                  </select>
                </div>

                <textarea
                  rows={3}
                  maxLength={MAX_STATEMENT_CHARS}
                  value={statementText}
                  onChange={(e) => setStatementText(e.target.value)}
                  placeholder="Type a plain-English witness statement mentioning landmarks & times..."
                  className="mb-2 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />

                <div className="mb-2 flex items-center gap-2">
                  <button
                    className="studio-btn"
                    title="Uses browser speech recognition, which may send audio online"
                    onClick={() =>
                      dictate(
                        (text) => setStatementText((prev) => prev + " " + text),
                        () =>
                          setErrMsg(
                            "Speech unavailable. Enter the statement as text.",
                          ),
                      )
                    }
                  >
                    Dictate
                  </button>
                </div>
                {/* Sample prompts */}
                {caseData.suggested_live_prompts.length > 0 && (
                  <div className="mb-2 space-y-1">
                    <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
                      Sample statements
                    </div>
                    {caseData.suggested_live_prompts.map((p, i) => (
                      <button
                        key={i}
                        onClick={() => setStatementText(p)}
                        className="line-clamp-2 w-full rounded border border-slate-800 bg-slate-950/80 px-2 py-1 text-left text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                      >
                        &ldquo;{p}&rdquo;
                      </button>
                    ))}
                  </div>
                )}

                {/* Optional Vision Photo Upload (gpt-6-luna) + Submit */}
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50">
                    {imageName ? (
                      <Camera className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span className="max-w-[130px] truncate">
                      {imageName ? imageName : "Note Photo (Vision)"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    onClick={handleExtract}
                    disabled={
                      extracting ||
                      !!draft ||
                      (!statementText.trim() && !imageBase64)
                    }
                    className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-[0_0_12px_rgba(6,182,212,0.35)] transition hover:bg-cyan-400 disabled:opacity-45"
                  >
                    {extracting ? "Reading…" : "Read statement"}
                  </button>
                </div>
              </div>
              {extracting && (
                <div className="reading-now">
                  <p>{statementText.trim() || imageName}</p>
                  <button
                    className="studio-btn"
                    onClick={() => pending.current?.abort("cancelled")}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {(extracting || trace.length > 0) && (
                <ol className="trace" role="status">
                  {[
                    "Statement received",
                    "AI reads people, places and times",
                    "You check what it understood",
                  ].map((title, i) => {
                    const event = trace[i],
                      next = trace[i + 1];
                    return (
                      <li
                        key={title}
                        className={
                          next || (event && accepted)
                            ? "done"
                            : event
                              ? "running"
                              : ""
                        }
                      >
                        <strong>
                          {i + 1}. {title}
                        </strong>
                        {event && (
                          <>
                            <time>{event.at.slice(11, 23)} UTC</time>
                            <small>
                              {event.detail}
                              {next &&
                                " · " + (next.ms - event.ms).toFixed(2) + " ms"}
                            </small>
                          </>
                        )}
                      </li>
                    );
                  })}
                  <li
                    className={!accepted ? "" : analyzing ? "running" : "done"}
                  >
                    <strong>4. Ray tests and Z3 check the claims</strong>
                    {accepted && !analyzing && report && (
                      <small>
                        {report.total_claims_evaluated} claims tested ·{" "}
                        {report.maxsat.minimal_correction_set.length} to review
                        · {report.solver_runtime_ms} ms
                      </small>
                    )}
                  </li>
                </ol>
              )}
              {draft && (
                <ClaimReview
                  key={draft.document.id}
                  caseData={caseData}
                  result={draft}
                  onDiscard={() => {
                    setDraft(null);
                    setTrace([]);
                    setLastMeta(null);
                  }}
                  onConfirm={(claims) => {
                    onAddExtracted(confirmed(draft, claims));
                    setAccepted(true);
                    setComposerOpen(false);
                    setDraft(null);
                    setStatementText("");
                    setImageBase64(null);
                    setImageName(null);
                  }}
                />
              )}
              {lastMeta && !draft && (
                <div className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-2 font-mono text-xs text-emerald-200">
                  <div>
                    Read {lastMeta.count} claim(s) with{" "}
                    {lastMeta.provider.replaceAll("_", " ")} ·{" "}
                    <strong>{lastMeta.model}</strong> ({lastMeta.latency}ms ·
                    est. ${lastMeta.cost.toFixed(5)})
                  </div>
                  {lastMeta.notes.map((n, idx) => (
                    <div key={idx} className="mt-0.5 text-amber-300">
                      ⚠ {n}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Scrollable Witness & Claim Cards */}
      <div
        className="flex-1 space-y-2.5 overflow-y-auto p-3"
        hidden={composerOpen && !!draft}
      >
        {accepted && (
          <p className="outcome" role="status">
            {analyzing || !report
              ? "Checking the claims you confirmed…"
              : `${report.total_claims_evaluated} claims tested · ${report.maxsat.minimal_correction_set.length} to review · ${report.solver_runtime_ms} ms`}
          </p>
        )}
        {caseData.claims.map((claim) => {
          const doc = caseData.documents.find((d) => d.id === claim.source_id);
          const isContradicted = mcsSet.has(claim.id);
          const isPinMoving = pinMoveClaimId === claim.id;

          return (
            <div
              key={claim.id}
              className={`rounded-xl border p-3 text-xs transition ${
                !claim.enabled
                  ? "border-slate-800/60 bg-slate-900/30 opacity-55"
                  : isContradicted
                    ? "border-rose-500/55 bg-rose-950/20"
                    : "border-slate-800 bg-slate-900/65"
              }`}
            >
              {/* Card Top Row */}
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-cyan-300">
                      {claim.id}
                    </span>
                    <span className="font-semibold text-slate-100">
                      {claim.source_name}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-xs uppercase ${
                        claim.is_hard_evidence
                          ? "bg-indigo-500/20 text-indigo-300"
                          : claim.source_type === "suspect"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {claim.source_type}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-400">
                    {claim.claim_type === "observation"
                      ? "3D Optical Sightline"
                      : "Spatio-Temporal Presence"}{" "}
                    ·{" "}
                    <button
                      onClick={() => onJumpToTime(claim.t_center_sec)}
                      className="text-cyan-300 underline decoration-dotted hover:text-cyan-200"
                    >
                      {formatCaseTime(caseData.epoch_label, claim.t_center_sec)}
                    </button>{" "}
                    (±{claim.uncertainty_sec}s)
                  </div>
                </div>

                {/* Enable/Disable Switch */}
                <label className="flex cursor-pointer items-center gap-1 text-xs text-slate-400">
                  <input
                    type="checkbox"
                    checked={claim.enabled}
                    onChange={(e) =>
                      onUpdateClaim(claim.id, { enabled: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                  Active
                </label>
              </div>

              {/* Verbatim Highlighted Document Excerpt */}
              {doc && (
                <div className="mb-2 rounded-lg border border-slate-800/80 bg-slate-950/75 p-2 text-xs leading-relaxed text-slate-300">
                  <div className="mb-1 flex items-center justify-between text-xs uppercase tracking-wider text-slate-500">
                    <span className="flex items-center gap-1">
                      <Quote className="h-2.5 w-2.5 text-cyan-400" />
                      Source Provenance
                    </span>
                    {claim.quote_verified && (
                      <span className="flex items-center gap-0.5 text-emerald-400">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        {claim.quote_source === "transcription"
                          ? "In AI photo reading"
                          : "Quote found"}
                      </span>
                    )}
                  </div>
                  {renderHighlightedText(doc.raw_text, claim.verbatim_quote)}
                </div>
              )}

              {claim.untested_reason && (
                <div className="untested">
                  <span>Not tested · {REASONS[claim.untested_reason]}</span>
                  <button
                    onClick={() =>
                      onUpdateClaim(
                        claim.id,
                        editClaim(caseData, claim, { untested_reason: "" }),
                      )
                    }
                  >
                    Test anyway
                  </button>
                </div>
              )}
              {claim.claim_type === "observation" && !claim.untested_reason && (
                <div className="space-y-2 my-2">
                  <label>
                    Test{" "}
                    <select
                      className="bg-slate-800 p-1"
                      value={claim.check ?? "sight"}
                      onChange={(e) =>
                        onUpdateClaim(claim.id, {
                          check: e.target.value as Claim["check"],
                        })
                      }
                    >
                      <option value="sight">Line of sight</option>
                      <option value="plate">Plate detail</option>
                      <option value="face">Face detail</option>
                      <option value="sound">Sound</option>
                    </select>
                  </label>
                  {(claim.check === "face" || claim.check === "plate") && (
                    <label>
                      {" "}
                      Night{" "}
                      <input
                        type="checkbox"
                        checked={!!claim.night}
                        onChange={(e) =>
                          onUpdateClaim(claim.id, { night: e.target.checked })
                        }
                      />
                    </label>
                  )}
                  {claim.camera &&
                    (["yaw", "pitch", "fov", "range_m"] as const).map((key) => (
                      <label key={key} className="block">
                        {
                          {
                            yaw: "Yaw (°)",
                            pitch: "Pitch (°)",
                            fov: "Field of View (°)",
                            range_m: "Sensor Range (m)",
                          }[key]
                        }{" "}
                        <output>{claim.camera![key].toFixed(1)}</output>
                        <input
                          type="range"
                          min={key === "yaw" ? -180 : key === "pitch" ? -90 : 1}
                          max={
                            key === "yaw"
                              ? 180
                              : key === "pitch"
                                ? 90
                                : key === "fov"
                                  ? 175
                                  : 300
                          }
                          value={claim.camera![key]}
                          onChange={(e) =>
                            onUpdateClaim(claim.id, {
                              camera: {
                                ...claim.camera!,
                                [key]: Number(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  {claim.check === "sound" &&
                    (
                      ["source_db", "ambient_db", "loss_per_wall_db"] as const
                    ).map((key) => (
                      <label className="block" key={key}>
                        {
                          {
                            source_db: "Source Level (dB)",
                            ambient_db: "Ambient Noise (dB)",
                            loss_per_wall_db: "Wall Loss (dB)",
                          }[key]
                        }{" "}
                        <output>{claim[key]}</output>
                        <input
                          type="range"
                          min="0"
                          max="150"
                          value={claim[key]}
                          onChange={(e) =>
                            onUpdateClaim(claim.id, {
                              [key]: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                </div>
              )}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1">
                    <Sliders className="h-3 w-3 text-cyan-400" />
                    Time Uncertainty Tolerance
                  </span>
                  <span className="font-mono font-semibold text-cyan-300">
                    ±{claim.uncertainty_sec}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={1}
                  value={claim.uncertainty_sec}
                  onChange={(e) =>
                    onUpdateClaim(claim.id, {
                      uncertainty_sec: parseFloat(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded bg-slate-800 accent-cyan-400"
                />
              </div>

              {/* Action Footer for Observation Claims: Reposition Pin Live in 3D */}
              {claim.claim_type === "observation" && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
                  <button
                    onClick={() => onStartPinMove(claim.id)}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition ${
                      isPinMoving
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200"
                    }`}
                  >
                    <MapPin className="h-3 w-3" />
                    {isPinMoving
                      ? "Click 3D Ground..."
                      : claim.observer_pos_override
                        ? "Relocate Pin (Moved)"
                        : "Move Witness Pin in 3D"}
                  </button>

                  {claim.observer_pos_override && (
                    <button
                      onClick={() =>
                        onUpdateClaim(claim.id, { observer_pos_override: null })
                      }
                      className="text-xs text-slate-400 underline hover:text-slate-200"
                    >
                      Reset Pin
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
