import { NextRequest, NextResponse } from "next/server";
import { pollLatestMeeting } from "@/lib/ingest/poll";

/**
 * Triggered by an external cron (cron-job.org, GitHub Actions) every 30-60s during a
 * live session, and by the "Refresh now" button in the UI. Detects the current/upcoming
 * OpenF1 session and, if one is live or just completed, pulls its latest data.
 */
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await pollLatestMeeting();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[ingest/poll] failed", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
