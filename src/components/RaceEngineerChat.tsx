"use client";

import { useEffect, useRef, useState } from "react";
import {
  askRaceEngineer,
  EngineerHttpError,
  toolLabel,
  type AgentStatus,
  type EngineerEvent,
} from "@/lib/raceEngineerStream";
import type { SessionStatus } from "@/types/api";

// One question and everything that happened while answering it.
type Step = {
  callId: string;
  name: string;
  hint: string | null; // e.g. "#16" when the tool was run for one driver
  state: "running" | "ok" | "failed";
  summary?: string;
  durationMs?: number;
};

type Turn = {
  id: number;
  question: string;
  phase: "running" | "done" | "stopped" | "error";
  steps: Step[];
  answer?: string;
  /** How the agent finished. Anything other than "answered" is shown as a warning. */
  agentStatus?: AgentStatus;
  /** Set when the server refused the question up front (e.g. rate limit). */
  errorMessage?: string;
};

const SUGGESTIONS = [
  "Who had the best pace, and on which tyres?",
  "Walk me through each driver's pit stop strategy.",
  "Were there any safety cars, flags or incidents?",
];

function driverHint(input: Record<string, unknown>): string | null {
  return typeof input.driverNumber === "number" ? `#${input.driverNumber}` : null;
}

export function RaceEngineerChat({
  sessionKey,
  sessionStatus,
}: {
  /** The OpenF1 session key (not our database id). Null if this session isn't linked to OpenF1. */
  sessionKey: number | null;
  sessionStatus: SessionStatus;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const nextId = useRef(1);

  const isRunning = turns.some((t) => t.phase === "running");
  // OpenF1's free tier only serves finished sessions, so there is nothing to ask about before that.
  const unavailableReason =
    sessionKey == null
      ? "This session isn't linked to OpenF1 data, so the race engineer can't look anything up."
      : sessionStatus !== "COMPLETED"
        ? "The race engineer works on completed sessions (OpenF1's free data is historical only)."
        : null;

  // Keep the newest message in view, and cancel any in-flight question if the user leaves the page.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns]);
  useEffect(() => () => abortRef.current?.abort(), []);

  function updateTurn(id: number, change: (t: Turn) => Turn) {
    setTurns((prev) => prev.map((t) => (t.id === id ? change(t) : t)));
  }

  function handleEvent(id: number, event: EngineerEvent) {
    switch (event.type) {
      case "tool_start":
        updateTurn(id, (t) =>
          t.steps.some((s) => s.callId === event.callId)
            ? t
            : {
                ...t,
                steps: [
                  ...t.steps,
                  { callId: event.callId, name: event.name, hint: driverHint(event.input), state: "running" },
                ],
              }
        );
        break;
      case "tool_end":
        updateTurn(id, (t) => ({
          ...t,
          steps: t.steps.map((s) =>
            s.callId === event.callId
              ? { ...s, state: event.ok ? "ok" : "failed", summary: event.summary, durationMs: event.durationMs }
              : s
          ),
        }));
        break;
      case "final":
        updateTurn(id, (t) => ({ ...t, phase: "done", answer: event.answer, agentStatus: event.status }));
        break;
      case "error":
        updateTurn(id, (t) => ({ ...t, phase: "error", errorMessage: event.message }));
        break;
      // "start" and "thinking" need no UI of their own: the "Working on it…" line covers them.
    }
  }

  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || isRunning || sessionKey == null || unavailableReason) return;

    const id = nextId.current++;
    setInput("");
    setTurns((prev) => [...prev, { id, question, phase: "running", steps: [] }]);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await askRaceEngineer({
        question,
        sessionKey,
        signal: controller.signal,
        onEvent: (event) => handleEvent(id, event),
      });
      // If the stream ended without a final answer (e.g. the connection dropped), don't spin forever.
      updateTurn(id, (t) =>
        t.phase === "running"
          ? { ...t, phase: "error", errorMessage: "The connection closed before an answer arrived. Try again." }
          : t
      );
    } catch (err) {
      if (controller.signal.aborted) {
        updateTurn(id, (t) => ({ ...t, phase: "stopped" }));
      } else {
        const message =
          err instanceof EngineerHttpError
            ? err.message
            : "Couldn't reach the race engineer. Check your connection and try again.";
        updateTurn(id, (t) => ({ ...t, phase: "error", errorMessage: message }));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  // Nothing to ask about: show a short notice instead of an empty chat box.
  if (unavailableReason) {
    return (
      <p className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4 text-sm text-neutral-500">
        {unavailableReason}
      </p>
    );
  }

  return (
    <div className="flex h-[34rem] flex-col rounded-lg border border-neutral-800 bg-neutral-900/50">
      <div className="flex-1 space-y-5 overflow-y-auto p-4" aria-live="polite">
        {turns.length === 0 && (
          <div>
            <p className="text-sm text-neutral-400">
              Ask anything about this session. The race engineer looks up the real timing data, then
              answers using only what it found.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} />
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="border-t border-neutral-800 p-3"
      >
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask the race engineer…"
            disabled={isRunning}
            maxLength={2000}
            className="flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-600 disabled:opacity-50"
          />
          {isRunning ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm font-medium text-neutral-300 hover:bg-neutral-800"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-md bg-cyan-600 px-3 py-2 text-sm font-medium text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              Send
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-neutral-600">
          Each question is answered on its own. It runs on a free AI tier, so questions are limited
          per person and per day.
        </p>
      </form>
    </div>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  const running = turn.phase === "running";
  const failedSteps = turn.steps.filter((s) => s.state === "failed").length;

  return (
    <div className="space-y-2">
      {/* the user's question */}
      <div className="text-right">
        <div className="inline-block max-w-[85%] rounded-lg bg-cyan-500/15 px-3 py-2 text-left text-sm text-cyan-100">
          {turn.question}
        </div>
      </div>

      {/* what the engineer is doing / did */}
      {turn.steps.length > 0 &&
        (running ? (
          <StepList steps={turn.steps} active />
        ) : (
          <details className="text-xs text-neutral-500">
            <summary className="cursor-pointer select-none hover:text-neutral-300">
              What I checked ({turn.steps.length} {turn.steps.length === 1 ? "lookup" : "lookups"}
              {failedSteps > 0 ? `, ${failedSteps} failed` : ""})
            </summary>
            <div className="mt-2">
              <StepList steps={turn.steps} />
            </div>
          </details>
        ))}

      {running && (
        <p className="flex items-center gap-2 text-sm text-neutral-500">
          <Spinner /> {turn.steps.length === 0 ? "Getting started…" : "Working on it…"}
        </p>
      )}

      {turn.phase === "done" && turn.answer && (
        <div
          className={`max-w-[92%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
            turn.agentStatus === "answered"
              ? "bg-neutral-800 text-neutral-200"
              : "border border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          <FormattedAnswer text={turn.answer} />
        </div>
      )}

      {turn.phase === "stopped" && <p className="text-sm text-neutral-500">Stopped.</p>}

      {turn.phase === "error" && (
        <p className="max-w-[92%] rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {turn.errorMessage}
        </p>
      )}
    </div>
  );
}

/** Free models sometimes ignore "no markdown" and wrap words in **double asterisks**. This page shows
 *  plain text, so turn those into bold instead of showing literal asterisks. */
function FormattedAnswer({ text }: { text: string }) {
  // The capture group keeps the **bold** pieces in the split result, so we can spot them.
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
          <strong key={i} className="font-semibold text-neutral-100">
            {part.slice(2, -2)}
          </strong>
        ) : (
          part
        )
      )}
    </>
  );
}

/** `active` is true while the question is still running; a step left unfinished after that (e.g. the
 *  user pressed Stop) shows a dash instead of a spinner that would never stop. */
function StepList({ steps, active }: { steps: Step[]; active?: boolean }) {
  return (
    <ul className="space-y-1 text-xs">
      {steps.map((s) => (
        <li key={s.callId} className="flex items-start gap-2 text-neutral-400">
          <span className="mt-0.5 w-3 shrink-0 text-center">
            {s.state === "running" ? (active ? <Spinner small /> : "–") : s.state === "ok" ? "✓" : "✕"}
          </span>
          <span className={s.state === "failed" ? "text-red-400" : undefined}>
            {toolLabel(s.name)}
            {s.hint && <span className="ml-1 text-neutral-600">{s.hint}</span>}
            {s.state !== "running" && s.durationMs != null && (
              <span className="ml-1 text-neutral-600">· {(s.durationMs / 1000).toFixed(1)}s</span>
            )}
            {s.state === "failed" && s.summary && <span className="ml-1 text-neutral-500">— {s.summary}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Spinner({ small }: { small?: boolean }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full border-2 border-neutral-600 border-t-cyan-400 ${
        small ? "h-2.5 w-2.5" : "h-3.5 w-3.5"
      }`}
      aria-hidden
    />
  );
}
