import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { LapsQuery } from "@/lib/validation/session";

/**
 * Lap-by-lap table data. Gap-to-leader isn't stored (OpenF1's /intervals data isn't modeled),
 * so it's derived here from cumulative lap time: for each lap number, gap = this driver's
 * cumulative race time minus the fastest cumulative time among drivers who'd reached that lap.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;

  const parsed = LapsQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { driverId, lapMin, lapMax } = parsed.data;

  const allLaps = await prisma.lap.findMany({
    where: { sessionId },
    include: {
      driver: {
        select: { id: true, driverNumber: true, fullName: true, teamName: true, teamColor: true },
      },
    },
    orderBy: [{ driverId: "asc" }, { lapNumber: "asc" }],
  });

  const bestLapTimeByDriver = new Map<string, number>();
  for (const lap of allLaps) {
    if (lap.lapTime == null) continue;
    const best = bestLapTimeByDriver.get(lap.driverId);
    if (best == null || lap.lapTime < best) bestLapTimeByDriver.set(lap.driverId, lap.lapTime);
  }

  const cumulativeByDriver = new Map<string, number>();
  const cumulativeByDriverAndLap = new Map<string, number>();
  for (const lap of allLaps) {
    if (lap.lapTime == null) continue;
    const running = (cumulativeByDriver.get(lap.driverId) ?? 0) + lap.lapTime;
    cumulativeByDriver.set(lap.driverId, running);
    cumulativeByDriverAndLap.set(`${lap.driverId}:${lap.lapNumber}`, running);
  }

  const minCumulativeByLap = new Map<number, number>();
  for (const lap of allLaps) {
    const cumulative = cumulativeByDriverAndLap.get(`${lap.driverId}:${lap.lapNumber}`);
    if (cumulative == null) continue;
    const min = minCumulativeByLap.get(lap.lapNumber);
    if (min == null || cumulative < min) minCumulativeByLap.set(lap.lapNumber, cumulative);
  }

  const result = allLaps
    .filter((lap) => !driverId || lap.driverId === driverId)
    .filter((lap) => lapMin == null || lap.lapNumber >= lapMin)
    .filter((lap) => lapMax == null || lap.lapNumber <= lapMax)
    .map((lap) => {
      const cumulative = cumulativeByDriverAndLap.get(`${lap.driverId}:${lap.lapNumber}`);
      const minCumulative = minCumulativeByLap.get(lap.lapNumber);
      const gapToLeader =
        cumulative != null && minCumulative != null ? cumulative - minCumulative : null;

      return {
        id: lap.id,
        driver: lap.driver,
        lapNumber: lap.lapNumber,
        lapTime: lap.lapTime,
        sector1Time: lap.sector1Time,
        sector2Time: lap.sector2Time,
        sector3Time: lap.sector3Time,
        compound: lap.compound,
        isPitLap: lap.isPitLap,
        isPersonalBest:
          lap.lapTime != null && lap.lapTime === bestLapTimeByDriver.get(lap.driverId),
        gapToLeader,
      };
    });

  return NextResponse.json(result);
}
