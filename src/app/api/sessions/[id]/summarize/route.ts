import { NextResponse } from "next/server";
import { generateSessionSummary } from "@/lib/ai/generateSummary";

/** Manual "Generate AI summary" trigger for the UI — also called automatically once a session completes. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  try {
    const summary = await generateSessionSummary(id);
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[ai/summarize] failed", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
