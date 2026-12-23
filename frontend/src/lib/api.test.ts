import { afterEach, describe, expect, it, vi } from "vitest";
import { flagship } from "./__fixtures__";
import {
  ApiError,
  analyzeCaseApi,
  extractStatementApi,
  formatCaseTime,
  type Stage,
} from "./api";

function respond(status: number, body: unknown) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("formatCaseTime", () => {
  it("adds case seconds to the clock label", () => {
    expect(formatCaseTime("20:10:00", 255)).toBe("20:14:15");
    expect(formatCaseTime("20:10:00", 0.4)).toBe("20:10:00");
  });

  it("wraps past midnight and never goes negative", () => {
    expect(formatCaseTime("23:59:30", 45)).toBe("00:00:15");
    expect(formatCaseTime("00:00:10", -60)).toBe("00:00:00");
  });
});

describe("API errors", () => {
  it.each([
    [429, { detail: "Too many requests. Try again in 12 s." }, "Too many requests. Try again in 12 s."],
    [413, "", "The upload is too large. Use a file under 6 MB."],
    [
      422,
      { detail: [{ msg: "String should have at most 4000 characters" }] },
      "Input rejected: String should have at most 4000 characters.",
    ],
    [500, "Internal Server Error", "API /api/analyze failed (500)."],
  ])("turns a %i response into a readable message", async (status, body, message) => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(status, body)));
    const error = await analyzeCaseApi(flagship).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(status);
    expect(error.message).toBe(message);
  });
});

describe("extractStatementApi", () => {
  const params = {
    caseData: flagship,
    authorName: "Test",
    sourceType: "witness" as const,
    statementText: "I saw it.",
    preferredProvider: "offline" as const,
  };

  function stream(chunks: string[]) {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
    return new Response(body, { status: 200 });
  }

  it("reports each stage and resolves with the final result, even across split chunks", async () => {
    const lines = [
      { stage: 1, at: "a", ms: 1, detail: "100 characters" },
      { stage: 2, at: "b", ms: 2, detail: "grounded" },
      { stage: 3, at: "c", ms: 3, detail: "1 extracted", result: { ok: 1 } },
    ].map((l) => JSON.stringify(l) + "\n");
    const all = lines.join("");
    // Split mid-line to check buffering.
    const chunks = [all.slice(0, 30), all.slice(30, 95), all.slice(95)];
    vi.stubGlobal("fetch", vi.fn(async () => stream(chunks)));
    const stages: Stage[] = [];
    const out = await extractStatementApi(params, (s) => stages.push(s), new AbortController().signal);
    expect(stages.map((s) => s.stage)).toEqual([1, 2, 3]);
    expect(out).toEqual({ ok: 1 });
    // The studio asks for claims only, so a person can check them first.
    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body)).review).toBe(true);
  });

  it("surfaces a server-side failure line", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => stream([JSON.stringify({ stage: 0, detail: "Provider failed" }) + "\n"])),
    );
    await expect(
      extractStatementApi(params, () => {}, new AbortController().signal),
    ).rejects.toThrow("Provider failed");
  });

  it("shows the rate-limit message instead of a connection error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => respond(429, { detail: "Too many requests. Try again in 5 s." })),
    );
    await expect(
      extractStatementApi(params, () => {}, new AbortController().signal),
    ).rejects.toThrow("Too many requests. Try again in 5 s.");
  });

  it("fails clearly when the stream ends early", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => stream([JSON.stringify({ stage: 1, at: "a", ms: 1, detail: "x" }) + "\n"])),
    );
    await expect(
      extractStatementApi(params, () => {}, new AbortController().signal),
    ).rejects.toThrow(/ended early/);
  });
});
