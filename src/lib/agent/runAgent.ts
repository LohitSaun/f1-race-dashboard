import OpenAI from "openai";
import { getOpenRouterClient } from "@/lib/ai/client";
import { executeTool, getOpenAITools } from "./tools";
import { SYSTEM_PROMPT, FORMAT_REMINDER } from "./prompt";

// The agent loop. Each "round" is one LLM request:
//   1. send the conversation + tool definitions to the model
//   2. if it asks for tools (tool_calls), run them, append each result as a "tool" message
//      with the matching tool_call_id, and go round again
//   3. if it answers in plain text, we're done
// Hard stop at MAX_ROUNDS; on the last round we set tool_choice "none" so the model is forced
// to answer with what it has instead of asking for yet another tool.

// Chosen from OpenRouter's free models that list "tools" + "tool_choice" in supported_parameters.
// Separate from RACE_ENGINEER_MODEL (summary/chat) so existing features are untouched.
export const AGENT_MODEL =
  process.env.OPENROUTER_AGENT_MODEL ?? "nvidia/nemotron-3-ultra-550b-a55b:free";

export const MAX_ROUNDS = 6;
// Time budget. The API route may run for at most ~150s (see maxDuration there), and a free model
// takes ~8-10s per round, so a broad question can use a lot of that. Once SOFT_DEADLINE_MS has
// passed we stop gathering data: the next request forbids tools and asks for the answer now.
export const SOFT_DEADLINE_MS = 55_000;
const LLM_REQUEST_TIMEOUT_MS = 40_000; // one hung AI request must not eat the whole budget
const OUT_OF_TIME_NUDGE =
  "Time is almost up. Answer now using only the data you already have. " +
  "If something is missing, say what you could not check.";
const MAX_COMPLETION_TOKENS = 8000; // reasoning models spend part of this "thinking"
const MAX_TOOL_RESULT_CHARS = 12_000; // safety net; tools already return small summaries

export type AgentStatus = "answered" | "max_rounds" | "rate_limited" | "error";

export interface TraceEntry {
  round: number;
  name: string;
  input: unknown;
  ok: boolean;
  /** Short human-readable description of the result (or the error message). */
  summary: string;
  durationMs: number;
}

export interface AgentResult {
  /** The final answer, or a user-facing message when status is not "answered". */
  answer: string;
  status: AgentStatus;
  trace: TraceEntry[];
  llmRequests: number;
  rounds: number;
  usage: { promptTokens: number; completionTokens: number };
}

/** Progress events, so a UI can show "Checking tyre stints..." while the agent works. */
export type AgentEvent =
  | { type: "thinking"; round: number }
  | { type: "tool_start"; round: number; callId: string; name: string; input: unknown }
  | {
      type: "tool_end";
      round: number;
      callId: string;
      name: string;
      ok: boolean;
      summary: string;
      durationMs: number;
    };

export interface RunAgentOptions {
  question: string;
  sessionKey: number;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
  /** Injected in tests so the loop can be checked without spending real LLM requests. */
  client?: Pick<OpenAI, "chat">;
  /** Injected in tests so the time budget can be checked without waiting. Defaults to Date.now. */
  now?: () => number;
}

/** One short line describing a tool result, e.g. "driver=LEC, paceBlocks[12], slowLaps[1]". */
function summarise(result: unknown): string {
  if (Array.isArray(result)) return `list of ${result.length}`;
  if (result && typeof result === "object") {
    return Object.entries(result)
      .filter(([, v]) => v !== undefined && v !== null)
      .slice(0, 6)
      .map(([k, v]) =>
        Array.isArray(v) ? `${k}[${v.length}]` : typeof v === "object" ? k : `${k}=${String(v)}`
      )
      .join(", ")
      .slice(0, 140);
  }
  return String(result).slice(0, 140);
}

/** Turn an API failure into a clear message. We never throw out of the agent for these. */
function describeLlmError(err: unknown): { status: AgentStatus; message: string } {
  if (err instanceof OpenAI.APIError && err.status === 429) {
    const text = `${err.message} ${JSON.stringify(err.error ?? "")}`;
    if (/per-day|daily|free-models-per-day/i.test(text)) {
      return {
        status: "rate_limited",
        message:
          "Daily AI limit reached. OpenRouter's free tier allows 50 requests per day, so the " +
          "Race Engineer is unavailable until the limit resets (or you add credits).",
      };
    }
    return {
      status: "rate_limited",
      message:
        "AI rate limit hit. The free tier allows 20 requests per minute and its models share " +
        "capacity with other users, so it may just be busy. Wait a minute and try again.",
    };
  }
  if (err instanceof Error && err.name === "AbortError") {
    return { status: "error", message: "The request was cancelled." };
  }
  const detail = err instanceof Error ? err.message : String(err);
  return { status: "error", message: `The AI service returned an error: ${detail.slice(0, 300)}` };
}

export async function runRaceEngineer(opts: RunAgentOptions): Promise<AgentResult> {
  const { question, sessionKey, onEvent, signal } = opts;
  const client = opts.client ?? getOpenRouterClient();
  const now = opts.now ?? Date.now;
  const startedAt = now();
  let nudged = false; // the "answer now" message is added once
  const toolDefs = getOpenAITools();

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Session key: ${sessionKey}\n\nQuestion: ${question}\n\n${FORMAT_REMINDER}` },
  ];

  const trace: TraceEntry[] = [];
  const usage = { promptTokens: 0, completionTokens: 0 };
  let llmRequests = 0;
  let rounds = 0;

  const finish = (status: AgentStatus, answer: string): AgentResult => {
    console.log(
      `[race-engineer] "${question.slice(0, 60)}" -> ${llmRequests} LLM request(s), ` +
        `${rounds} round(s), ${trace.length} tool call(s), ` +
        `${usage.promptTokens}+${usage.completionTokens} tokens, status=${status}`
    );
    return { answer, status, trace, llmRequests, rounds, usage };
  };

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    rounds = round;
    onEvent?.({ type: "thinking", round });

    // Last round, or out of time: forbid more tool calls so the model must answer with what it has.
    const outOfTime = now() - startedAt >= SOFT_DEADLINE_MS;
    if (outOfTime && !nudged) {
      messages.push({ role: "user", content: OUT_OF_TIME_NUDGE });
      nudged = true;
    }

    let response: OpenAI.Chat.ChatCompletion;
    try {
      llmRequests++;
      response = await client.chat.completions.create(
        {
          model: AGENT_MODEL,
          messages,
          tools: toolDefs,
          tool_choice: round === MAX_ROUNDS || outOfTime ? "none" : "auto",
          max_tokens: MAX_COMPLETION_TOKENS,
        },
        // 1 retry, not the client default of 5: on a free tier every retry spends the daily quota.
        { maxRetries: 1, signal, timeout: LLM_REQUEST_TIMEOUT_MS }
      );
    } catch (err) {
      const { status, message } = describeLlmError(err);
      return finish(status, message);
    }

    usage.promptTokens += response.usage?.prompt_tokens ?? 0;
    usage.completionTokens += response.usage?.completion_tokens ?? 0;

    const choice = response.choices[0];
    const message = choice?.message;
    if (!message) return finish("error", "The model returned an empty response.");

    const toolCalls = (message.tool_calls ?? []).filter((tc) => tc.type === "function");

    // No tool calls -> this is the final answer.
    if (toolCalls.length === 0) {
      const answer = message.content?.trim();
      if (!answer) {
        return finish(
          "error",
          `The model returned no answer (finish_reason: ${choice.finish_reason}). ` +
            "It may have run out of tokens while reasoning — try again."
        );
      }
      return finish("answered", answer);
    }

    // Keep the assistant turn in the conversation, including its tool_calls (required by the
    // API) and any reasoning_details (OpenRouter asks for these to be passed back unchanged).
    const assistantTurn: Record<string, unknown> = {
      role: "assistant",
      content: message.content ?? "",
      tool_calls: toolCalls,
    };
    const reasoningDetails = (message as unknown as Record<string, unknown>).reasoning_details;
    if (reasoningDetails) assistantTurn.reasoning_details = reasoningDetails;
    messages.push(assistantTurn as unknown as OpenAI.Chat.ChatCompletionMessageParam);

    // Run all requested tools in parallel; each result is a string for its "tool" message.
    const results = await Promise.all(
      toolCalls.map(async (tc) => {
        const started = Date.now();
        let input: unknown = tc.function.arguments;
        let ok = true;
        let content: string;
        let summary: string;
        let announced = false; // so "tool_start" is emitted exactly once per call
        try {
          try {
            input = JSON.parse(tc.function.arguments || "{}");
          } catch {
            throw new Error(`Arguments were not valid JSON: ${tc.function.arguments.slice(0, 100)}`);
          }
          onEvent?.({ type: "tool_start", round, callId: tc.id, name: tc.function.name, input });
          announced = true;
          const result = await executeTool(tc.function.name, input);
          content = JSON.stringify(result);
          summary = summarise(result);
          if (content.length > MAX_TOOL_RESULT_CHARS) {
            content = JSON.stringify({
              error: `Result too large (${content.length} chars). Ask for a narrower range or one driver.`,
            });
            ok = false;
            summary = "result too large, rejected";
          }
        } catch (err) {
          // Bad arguments, unknown tool, OpenF1 failure, missing data: hand the message back
          // to the model as the tool result so it can correct itself on the next round.
          ok = false;
          summary = err instanceof Error ? err.message : String(err);
          content = JSON.stringify({ error: summary });
          if (!announced) {
            onEvent?.({ type: "tool_start", round, callId: tc.id, name: tc.function.name, input });
          }
        }
        const durationMs = Date.now() - started;
        const entry: TraceEntry = { round, name: tc.function.name, input, ok, summary, durationMs };
        onEvent?.({
          type: "tool_end",
          round,
          callId: tc.id,
          name: tc.function.name,
          ok,
          summary,
          durationMs,
        });
        return { id: tc.id, content, entry };
      })
    );

    // Promise.all keeps the model's call order, so the trace and messages match what it asked for
    // (events above fire in real time, in completion order, which is what a live UI wants).
    for (const r of results) {
      trace.push(r.entry);
      messages.push({ role: "tool", tool_call_id: r.id, content: r.content });
    }
  }

  // Only reachable if the model ignored tool_choice "none" on the final round.
  return finish(
    "max_rounds",
    `Stopped after ${MAX_ROUNDS} rounds without a final answer. Try a narrower question.`
  );
}
