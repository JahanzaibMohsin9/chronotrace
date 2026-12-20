import type {
  AnalysisReport,
  BenchmarkSuiteReport,
  ExtractStatementResponse,
  ForensicCase,
  HealthResponse,
} from "./types";

// Match the backend caps in app/models.py.
export const MAX_STATEMENT_CHARS = 4000;
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8010";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Turns an error response into a message the panels can show as is.
async function apiError(res: Response, path: string): Promise<ApiError> {
  if (res.status === 413)
    return new ApiError("The upload is too large. Use a file under 6 MB.", 413);
  let detail: unknown;
  try {
    detail = ((await res.json()) as { detail?: unknown }).detail;
  } catch {}
  if (typeof detail === "string") return new ApiError(detail, res.status);
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string")
    return new ApiError(`Input rejected: ${detail[0].msg}.`, res.status);
  return new ApiError(`API ${path} failed (${res.status}).`, res.status);
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) throw await apiError(res, path);
  return (await res.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return apiJson<HealthResponse>("/api/health");
}

export async function fetchCases(
  signal?: AbortSignal,
): Promise<ForensicCase[]> {
  return apiJson<ForensicCase[]>("/api/cases", { signal });
}

export async function analyzeCaseApi(
  fcase: ForensicCase,
  options: { tFocusSec?: number; signal?: AbortSignal } = {},
): Promise<AnalysisReport> {
  return apiJson<AnalysisReport>("/api/analyze", {
    method: "POST",
    body: JSON.stringify({
      case: fcase,
      t_focus_sec: options.tFocusSec ?? null,
    }),
    signal: options.signal,
  });
}

export type Stage = { stage: number; at: string; ms: number; detail: string };
export const enhanceBrief = (report: AnalysisReport, claim_id: string) =>
  apiJson<import("./types").Brief>("/api/cross-examine", {
    method: "POST",
    body: JSON.stringify({ report, claim_id, enhance: true }),
  });
export async function extractStatementApi(
  params: {
    caseData: ForensicCase;
    authorName: string;
    sourceType: "witness" | "suspect" | "sensor" | "gps" | "keycard" | "camera";
    statementText: string;
    imageBase64?: string | null;
    preferredProvider: "auto" | "openai" | "deepseek" | "offline";
  },
  onStage: (s: Stage) => void,
  signal: AbortSignal,
) {
  const stream = await fetch(API_BASE + "/api/intake", {
    headers: { "Content-Type": "application/json" },
    signal,
    method: "POST",
    body: JSON.stringify({
      case: params.caseData,
      author_name: params.authorName,
      source_type: params.sourceType,
      statement_text: params.statementText,
      image_base64: params.imageBase64 ?? null,
      preferred_provider: params.preferredProvider,
    }),
  });
  if (!stream.ok) throw await apiError(stream, "/api/intake");
  if (!stream.body)
    throw Error("Cannot reach intake. Check the connection and retry.");
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) throw Error("Intake ended early. Please retry.");
    pending += value;
    const lines = pending.split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line) as Stage & {
        result?: ExtractStatementResponse;
        report?: AnalysisReport;
      };
      const { stage, at, ms, detail, result, report } = event;
      if (!stage) throw Error(detail);
      onStage({ stage, at, ms, detail });
      if (result && report) return { result, report };
    }
  }
}

export async function runBenchmarkApi(): Promise<BenchmarkSuiteReport> {
  return apiJson<BenchmarkSuiteReport>("/api/benchmark");
}

export function formatCaseTime(epochLabel: string, offsetSec: number): string {
  const parts = epochLabel.split(":").map((n) => parseInt(n, 10));
  if (parts.length < 2 || parts.some(Number.isNaN)) {
    return `T+${Math.round(offsetSec)}s`;
  }
  const baseSecs =
    (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
  const total = Math.max(0, Math.round(baseSecs + offsetSec));
  const hh = Math.floor(total / 3600) % 24;
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(
    ss,
  ).padStart(2, "0")}`;
}
export const importScene = (query: string, floorplan = false, image?: string) =>
  apiJson<ForensicCase>("/api/scene", {
    method: "POST",
    body: JSON.stringify({ query, floorplan, image }),
  });
