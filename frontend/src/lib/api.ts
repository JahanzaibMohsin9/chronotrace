import type {
  AnalysisReport,
  BenchmarkSuiteReport,
  ExtractStatementResponse,
  ForensicCase,
  HealthResponse,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8010";

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${path} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return apiJson<HealthResponse>("/api/health");
}

export async function fetchCases(): Promise<ForensicCase[]> {
  return apiJson<ForensicCase[]>("/api/cases");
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

export async function extractStatementApi(params: {
  caseData: ForensicCase;
  authorName: string;
  sourceType: "witness" | "suspect" | "sensor" | "gps" | "keycard" | "camera";
  statementText: string;
  imageBase64?: string | null;
  preferredProvider: "auto" | "openai" | "deepseek" | "offline";
}): Promise<ExtractStatementResponse> {
  return apiJson<ExtractStatementResponse>("/api/extract", {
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
