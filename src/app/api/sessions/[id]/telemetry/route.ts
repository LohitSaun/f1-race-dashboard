import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { TelemetryQuery } from "@/lib/validation/session";
import { fetchAndCacheTelemetryForLap } from "@/lib/ingest/upsertSessionData";

type Point = {
  t: number;
  distance: number;
  speed: number;
  throttle: number | null;
  brake: number | null;
  rpm: number | null;
  drs: number | null;
  gear: number | null;
};

/**
 * Speed-vs-distance traces for 2+ drivers on one lap — the headline speed comparison chart.
 *
 * Historical weekends backfilled via prisma/backfill.ts intentionally skip telemetry (bulk
 * pre-fetching it for every driver across years of history would be tens of thousands of
 * OpenF1 requests). Instead, telemetry is fetched here on first view and cached from then on —
 * a session that's never had this lap/driver combo requested yet costs one extra OpenF1
 * round-trip; every request after that is served straight from the DB.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;

  const parsed = TelemetryQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { driverIds, lap: lapNumber } = parsed.data;

  const existing = await prisma.telemetry.findMany({
    where: { sessionId, driverId: { in: driverIds }, lapNumber },
  });
  const missingDriverIds = driverIds.filter((id) => !existing.some((t) => t.driverId === id));

  if (missingDriverIds.length > 0) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { openf1SessionKey: true },
    });

    if (session?.openf1SessionKey) {
      const [drivers, laps] = await Promise.all([
        prisma.driver.findMany({ where: { id: { in: missingDriverIds } } }),
        prisma.lap.findMany({
          where: { sessionId, driverId: { in: missingDriverIds }, lapNumber, lapTime: { not: null } },
        }),
      ]);
      const driverById = new Map(drivers.map((d) => [d.id, d]));
      const lapByDriverId = new Map(laps.map((l) => [l.driverId, l]));

      for (const driverId of missingDriverIds) {
        const driver = driverById.get(driverId);
        const lap = lapByDriverId.get(driverId);
        if (!driver || !lap?.lapTime) continue;

        await fetchAndCacheTelemetryForLap({
          sessionId,
          openf1SessionKey: session.openf1SessionKey,
          driverNumber: driver.driverNumber,
          driverId,
          lapNumber,
          lapTime: lap.lapTime,
        });
      }
    }
  }

  const rows = await prisma.telemetry.findMany({
    where: { sessionId, driverId: { in: driverIds }, lapNumber },
    include: {
      driver: {
        select: { id: true, driverNumber: true, fullName: true, teamName: true, teamColor: true },
      },
    },
  });

  const result = rows.map((row) => ({
    driver: row.driver,
    lapNumber: row.lapNumber,
    points: row.points as unknown as Point[],
  }));

  return NextResponse.json(result);
}
