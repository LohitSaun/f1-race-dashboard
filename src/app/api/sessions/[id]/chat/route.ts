import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOpenRouterClient, RACE_ENGINEER_MODEL } from "@/lib/ai/client";
import { buildSessionContext } from "@/lib/ai/sessionContext";
import { ChatRequest } from "@/lib/validation/chat";

/**
 * Free-form Q&A about a session's stored data, streamed back to the chat panel.
 * Rebuilds the session context per request (cheap DB reads) rather than caching it —
 * simpler than invalidating a cache when new laps land during a live session.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;

  const body = await req.json().catch(() => null);
  const parsed = ChatRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { question } = parsed.data;

  const [context, existingSummary] = await Promise.all([
    buildSessionContext(sessionId),
    prisma.aISummary.findUnique({ where: { sessionId } }),
  ]);

  const stream = await getOpenRouterClient().chat.completions.create({
    model: RACE_ENGINEER_MODEL,
    // Reasoning models spend tokens on internal reasoning before the visible answer, and that
    // counts against max_tokens — sized up from a plain-chat-sized budget to leave room for both.
    max_tokens: 4096,
    stream: true,
    messages: [
      {
        role: "system",
        content:
          "You are an F1 race engineer answering questions about one specific session for an " +
          "engineer or fan looking at a dashboard. Answer only from the session data provided — " +
          "if the data doesn't cover what's asked (e.g. it needs telemetry or radio comms you " +
          "don't have), say so plainly rather than guessing. Be concise and specific: cite drivers, " +
          "lap numbers, and times. Reply in plain prose, no markdown formatting (no headers, " +
          "bold/italic markers, or bullet/numbered lists) — this renders as plain text.",
      },
      {
        role: "user",
        content:
          `Session data:\n\n${context}\n\n` +
          (existingSummary ? `Existing debrief summary:\n${existingSummary.summary}\n\n` : "") +
          `Question: ${question}`,
      },
    ],
  });

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content;
          if (text) controller.enqueue(encoder.encode(text));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
