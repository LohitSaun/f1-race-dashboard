import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Lightweight status check for the client to poll (via React Query) so the UI can show a
 * "LIVE" badge and jump straight to the active session. Distinct from /api/ingest/poll,
 * which actually pulls fresh data from OpenF1 and is meant for a cron, not per-client polling.
 */
export async function GET() {
  const liveSession = await prisma.session.findFirst({
    where: { status: "LIVE" },
    include: {
      raceWeekend: {
        select: { id: true, circuitName: true, country: true, year: true, round: true },
      },
    },
  });

  return NextResponse.json({ liveSession });
}
