import { NextResponse } from "next/server";
import { RaceEngineerRequest } from "@/lib/validation/raceEngineer";
import { runRaceEngineer, AGENT_MODEL } from "@/lib/agent/runAgent";
import { openf1Agent } from "@/lib/openf1/client";
import { acquireRateLimit, clientIp, raceEngineerRules, type RateLimitResult } from "@/lib/rateLimit";

// The agent loop (up to 6 free-model rounds + OpenF1 calls) can take 40-60s on a broad question,
// so 60s was too close. This project has Vercel's Fluid compute on, which allows longer runs.
// The agent also stops gathering data after SOFT_DEADLINE_MS (see runAgent.ts), well before this.
export const maxDuration = 150;

/**
 * POST /api/race-engineer   body: { question: string, sessionKey: number }
 *
 * Streams newline-delimited JSON (one event per line, Content-Type application/x-ndjson):
 *   {"type":"start","sessionKey":9839,"model":"..."}
 *   {"type":"thinking","round":1}
 *   {"type":"tool_start","round":1,"callId":"..","name":"getTyreStints","input":{...}}
 *   {"type":"tool_end","round":1,"callId":"..","name":"..","ok":true,"summary":"..","durationMs":12}
 *   {"type":"final","answer":"..","status":"answered","trace":[..],"llmRequests":3,"rounds":3,"usage":{..}}
 * or, if something unexpected breaks: {"type":"error","message":".."}
 *
 * Rate limited (free LLM tier): per IP and globally, see raceEngineerRules() in lib/rateLimit.ts.
 * Over the limit -> HTTP 429 with a Retry-After header and { error, scope, retryAfterSeconds }.
 * A UI reads the stream line by line to show "Checking tyre stints..." while it waits.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = RaceEngineerRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { question, sessionKey } = parsed.data;

  // Rate limit FIRST: it also protects the OpenF1 request budget (the session check below hits
  // OpenF1) and must happen before any parallel burst can get through.
  let limit: RateLimitResult;
  try {
    limit = await acquireRateLimit({ name: "race-engineer", ip: clientIp(req), rules: raceEngineerRules() });
  } catch (err) {
    // If we can't count requests we can't protect the free quota, so refuse rather than allow.
    console.error("[race-engineer] rate limiter unavailable:", err);
    return NextResponse.json({ error: "The Race Engineer is temporarily unavailable. Try again shortly." }, { status: 503 });
  }
  if (!limit.ok) {
    return NextResponse.json(
      { error: limit.message, scope: limit.scope, retryAfterSeconds: limit.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  // Cheap guard before spending any of the free LLM quota: make sure the session exists.
  // (One OpenF1 request, cached afterwards.) A bad session doesn't use up the user's allowance.
  try {
    const [session] = await openf1Agent.getSessions({ session_key: sessionKey });
    if (!session) {
      await limit.release();
      return NextResponse.json({ error: `No OpenF1 session found with sessionKey ${sessionKey}` }, { status: 404 });
    }
  } catch {
    await limit.release();
    return NextResponse.json({ error: "Could not reach OpenF1 to check the session. Try again." }, { status: 502 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      // If the browser disconnects, stop writing (enqueue on a closed stream throws).
      req.signal.addEventListener("abort", () => {
        closed = true;
      });
      const send = (event: object) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          closed = true;
        }
      };

      send({ type: "start", sessionKey, model: AGENT_MODEL });
      try {
        const result = await runRaceEngineer({
          question,
          sessionKey,
          signal: req.signal,
          onEvent: send, // agent progress events go straight into the stream
        });
        send({ type: "final", ...result });
      } catch (err) {
        send({ type: "error", message: err instanceof Error ? err.message : "Unexpected error" });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed by a client disconnect
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform", // stop proxies buffering the stream
    },
  });
}
