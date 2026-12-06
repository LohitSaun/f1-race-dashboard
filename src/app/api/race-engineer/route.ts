import { NextResponse } from "next/server";
import { RaceEngineerRequest } from "@/lib/validation/raceEngineer";
import { runRaceEngineer, AGENT_MODEL } from "@/lib/agent/runAgent";
import { openf1Agent } from "@/lib/openf1/client";

// Allow the agent loop (up to 6 LLM rounds + OpenF1 calls) more than the default time.
export const maxDuration = 60;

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
 * A UI reads the stream line by line to show "Checking tyre stints..." while it waits.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = RaceEngineerRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { question, sessionKey } = parsed.data;

  // Cheap guard before spending any of the free LLM quota: make sure the session exists.
  // (One OpenF1 request, cached afterwards.)
  try {
    const [session] = await openf1Agent.getSessions({ session_key: sessionKey });
    if (!session) {
      return NextResponse.json({ error: `No OpenF1 session found with sessionKey ${sessionKey}` }, { status: 404 });
    }
  } catch {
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
