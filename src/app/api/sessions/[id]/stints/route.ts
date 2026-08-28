import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Tyre stints with per-lap degradation data: for each lap in the stint, tyre age and the
 * lap-time delta vs. the stint's own best lap (so the slope reads as pure degradation,
 * independent of fuel load or track position).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: sessionId } = await params;

  const [stints, laps] = await Promise.all([
    prisma.tyreStint.findMany({
      where: { sessionId },
      include: {
        driver: {
          select: { id: true, driverNumber: true, fullName: true, teamName: true, teamColor: true },
        },
      },
      orderBy: [{ driverId: "asc" }, { stintNumber: "asc" }],
    }),
    prisma.lap.findMany({
      where: { sessionId, isPitLap: false, lapTime: { not: null } },
      select: { driverId: true, lapNumber: true, lapTime: true },
    }),
  ]);

  const lapsByDriver = new Map<string, typeof laps>();
  for (const lap of laps) {
    const arr = lapsByDriver.get(lap.driverId) ?? [];
    arr.push(lap);
    lapsByDriver.set(lap.driverId, arr);
  }

  const result = stints.map((stint) => {
    const driverLaps = lapsByDriver.get(stint.driverId) ?? [];
    const stintLaps = driverLaps.filter(
      (l) => l.lapNumber >= stint.lapStart && (stint.lapEnd == null || l.lapNumber <= stint.lapEnd)
    );

    const bestLapTime = stintLaps.reduce(
      (min, l) => (l.lapTime! < min ? l.lapTime! : min),
      Infinity
    );

    const points = stintLaps
      .sort((a, b) => a.lapNumber - b.lapNumber)
      .map((l) => ({
        lapNumber: l.lapNumber,
        tyreAge: stint.tyreAgeAtStart + (l.lapNumber - stint.lapStart),
        lapTime: l.lapTime,
        deltaFromStintBest: Number.isFinite(bestLapTime) ? l.lapTime! - bestLapTime : null,
      }));

    return {
      id: stint.id,
      driver: stint.driver,
      stintNumber: stint.stintNumber,
      compound: stint.compound,
      lapStart: stint.lapStart,
      lapEnd: stint.lapEnd,
      tyreAgeAtStart: stint.tyreAgeAtStart,
      points,
    };
  });

  return NextResponse.json(result);
}
