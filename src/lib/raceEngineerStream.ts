// Browser-side helper for POST /api/race-engineer. That endpoint streams newline-delimited JSON
// (one event per line) while the agent works. This file sends the question and turns the stream
// into callbacks, so the chat component never has to deal with fetch/streams itself.
// It imports nothing from the server code, so it is safe to use in client components.

export type AgentStatus = "answered" | "max_rounds" | "rate_limited" | "error";

export type EngineerEvent =
  | { type: "start"; sessionKey: number; model: string }
  | { type: "thinking"; round: number }
  | { type: "tool_start"; round: number; callId: string; name: string; input: Record<string, unknown> }
  | { type: "tool_end"; round: number; callId: string; name: string; ok: boolean; summary: string; durationMs: number }
  | { type: "final"; answer: string; status: AgentStatus; llmRequests: number; rounds: number }
  | { type: "error"; message: string };

/** The server refused the request before the agent started (bad input, rate limit, ...). */
export class EngineerHttpError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "EngineerHttpError";
  }
}

/** Plain-English labels for the agent's tools, shown while it works. */
const TOOL_LABELS: Record<string, string> = {
  getSessionInfo: "Reading session info",
  getDrivers: "Looking up the drivers",
  getLapTimes: "Analysing lap times",
  getTyreStints: "Checking tyre stints",
  getPitStops: "Checking pit stops",
  getPositions: "Tracking position changes",
  getRaceControl: "Reading race control messages",
  getWeather: "Checking the weather",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

export async function askRaceEngineer(opts: {
  question: string;
  sessionKey: number;
  signal?: AbortSignal;
  onEvent: (event: EngineerEvent) => void;
}): Promise<void> {
  const res = await fetch("/api/race-engineer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: opts.question, sessionKey: opts.sessionKey }),
    signal: opts.signal,
  });

  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    // 429/404/502/503 send { error: "readable message" }. A 400 sends a validation object instead.
    const message =
      typeof body?.error === "string"
        ? body.error
        : res.status === 400
          ? "That question could not be sent. Check it is between 1 and 2000 characters."
          : `Request failed (${res.status}).`;
    throw new EngineerHttpError(message, res.status, body?.retryAfterSeconds);
  }

  // The stream arrives in arbitrary chunks, and one chunk can end in the middle of a line.
  // So keep the unfinished tail in `buffer` and only parse complete lines.
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const flushLine = (line: string) => {
    if (!line.trim()) return;
    try {
      opts.onEvent(JSON.parse(line) as EngineerEvent);
    } catch {
      // ignore a malformed line rather than breaking the whole answer
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(flushLine);
  }
  flushLine(buffer + decoder.decode());
}
