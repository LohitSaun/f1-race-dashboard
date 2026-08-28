import OpenAI from "openai";

// OpenRouter (https://openrouter.ai) is OpenAI-API-compatible, so this uses the `openai`
// package rather than a dedicated SDK — just pointed at OpenRouter's base URL with an
// OpenRouter API key. Free-tier models there change over time, so the model id is an env
// var rather than hardcoded; see .env.example for how to pick a current one.
//
// Lazily constructed: the `openai` SDK throws immediately if `apiKey` is empty, and Next.js
// evaluates route modules (so this file's top level runs) during `next build`'s page-data
// collection step — a build with no OPENROUTER_API_KEY set would fail before any request
// ever happens. Deferring construction to first use means a missing key only surfaces as a
// real error when an AI feature is actually called, not as a build failure.
let client: OpenAI | undefined;

export function getOpenRouterClient(): OpenAI {
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
      // Free-tier models on OpenRouter share capacity across every user on that model, so a
      // 429 here often just means "busy right now," not "your quota is used up" — the SDK's
      // built-in retry (exponential backoff) rides out most of these. Bumped above the
      // default of 2 since shared-pool congestion can outlast a couple of quick retries.
      maxRetries: 5,
    });
  }
  return client;
}

// z-ai/glm-5.2:free was the original default but sat under sustained shared-pool congestion
// (confirmed via OpenRouter's error metadata — other popular free models hit the same thing
// at the same time). nvidia/nemotron-3-super-120b-a12b:free responded reliably in testing and
// supports structured outputs; override with OPENROUTER_MODEL if this one gets crowded too.
export const RACE_ENGINEER_MODEL =
  process.env.OPENROUTER_MODEL ?? "nvidia/nemotron-3-super-120b-a12b:free";
