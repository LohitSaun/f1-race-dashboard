import { NextResponse } from "next/server";
import { pollLatestMeeting } from "@/lib/ingest/poll";

/**
 * "Refresh now" button for the UI. Same underlying poll as /api/ingest/poll, but with no
 * secret requirement — it's a same-origin call from our own app, not an external cron, so
 * there's no reason to ship CRON_SECRET to the client.
 */
export async function POST() {
  try {
    const result = await pollLatestMeeting();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[ingest/refresh] failed", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
