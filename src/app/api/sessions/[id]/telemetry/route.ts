import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { TelemetryQuery } from "@/lib/validation/session";

/** Speed-vs-distance traces for 2+ drivers on one lap — the headline speed comparison chart. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;

  const parsed = TelemetryQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { driverIds, lap } = parsed.data;

  const rows = await prisma.telemetry.findMany({
    where: { sessionId, driverId: { in: driverIds }, lapNumber: lap },
    include: {
      driver: {
        select: { id: true, driverNumber: true, fullName: true, teamName: true, teamColor: true },
      },
    },
  });

  const result = rows.map((row) => ({
    driver: row.driver,
    lapNumber: row.lapNumber,
    points: row.points as unknown as {
      t: number;
      distance: number;
      speed: number;
      throttle: number | null;
      brake: number | null;
      rpm: number | null;
      drs: number | null;
      gear: number | null;
    }[],
  }));

  return NextResponse.json(result);
}
