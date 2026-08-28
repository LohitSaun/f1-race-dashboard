import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getOpenRouterClient, RACE_ENGINEER_MODEL } from "./client";
import { buildSessionContext } from "./sessionContext";

const SessionSummaryOutput = z.object({
  summary: z
    .string()
    .describe(
      "A 3-4 paragraph natural-language session summary in the voice of an F1 race engineer debrief."
    ),
  keyInsights: z
    .array(
      z.object({
        title: z.string().describe("Short label, e.g. 'Steepest tyre deg' or 'VER undercut'"),
        description: z.string().describe("1-2 sentence explanation with specifics (drivers, laps, times)"),
        category: z.enum([
          "tyre_degradation",
          "sector_swing",
          "strategy",
          "fastest_lap",
          "other",
        ]),
      })
    )
    .min(3)
    .max(5)
    .describe("3-5 standout moments from the session"),
});

/**
 * Generates the one-time AI summary for a completed session and stores it in AISummary.
 * Safe to call more than once — upserts, so a re-run just regenerates.
 */
export async function generateSessionSummary(sessionId: string) {
  const context = await buildSessionContext(sessionId);

  const response = await getOpenRouterClient().chat.completions.create({
    model: RACE_ENGINEER_MODEL,
    // Reasoning models (like the current default) spend tokens on internal reasoning before
    // the final answer, and those count against max_tokens — smaller budgets were cutting the
    // actual JSON off mid-string. A clean run used ~700 completion tokens; 16000 leaves margin.
    max_tokens: 16000,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "session_summary",
        strict: true,
        schema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            keyInsights: {
              type: "array",
              minItems: 3,
              maxItems: 5,
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  description: { type: "string" },
                  category: {
                    type: "string",
                    enum: ["tyre_degradation", "sector_swing", "strategy", "fastest_lap", "other"],
                  },
                },
                required: ["title", "description", "category"],
                additionalProperties: false,
              },
            },
          },
          required: ["summary", "keyInsights"],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: "system",
        content:
          "You are an experienced Formula 1 race engineer producing a post-session debrief for " +
          "engineers and fans. Be specific — cite driver names, lap numbers, and lap times from " +
          "the data given. Never invent data that isn't in the summary below. Write `summary` as " +
          "3-4 flowing prose paragraphs, plain text only — no markdown headers, bold/italic " +
          "markers, or bullet/numbered lists. Separate paragraphs with a blank line.",
      },
      {
        role: "user",
        content: `Here is the session data:\n\n${context}\n\nWrite the debrief summary and flag the standout moments.`,
      },
    ],
  });

  const raw = response.choices[0]?.message?.content;
  if (!raw) {
    throw new Error("AI summary generation returned no content");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`AI summary generation returned invalid JSON: ${raw.slice(0, 200)}`);
  }

  const { summary, keyInsights } = SessionSummaryOutput.parse(parsed);

  return prisma.aISummary.upsert({
    where: { sessionId },
    create: { sessionId, summary, keyInsights, generatedAt: new Date() },
    update: { summary, keyInsights, generatedAt: new Date() },
  });
}
