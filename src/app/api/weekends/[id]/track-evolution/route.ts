import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const SESSION_ORDER = ["FP1", "FP2", "FP3", "QUALIFYING", "SPRINT_QUALIFYING", "SPRINT", "RACE"];

/** Best (non-pit) lap time per session in the weekend, in session order — shows the track evolving. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const sessions = await prisma.session.findMany({
    where: { raceWeekendId: id },
    select: { id: true, type: true },
  });

  const points = await Promise.all(
    sessions.map(async (session) => {
      const bestLap = await prisma.lap.findFirst({
        where: { sessionId: session.id, isPitLap: false, lapTime: { not: null } },
        orderBy: { lapTime: "asc" },
        include: { driver: { select: { fullName: true, teamName: true, teamColor: true } } },
      });

      return {
        sessionId: session.id,
        sessionType: session.type,
        bestLapTime: bestLap?.lapTime ?? null,
        driver: bestLap
          ? {
              fullName: bestLap.driver.fullName,
              teamName: bestLap.driver.teamName,
              teamColor: bestLap.driver.teamColor,
            }
          : null,
      };
    })
  );

  points.sort((a, b) => SESSION_ORDER.indexOf(a.sessionType) - SESSION_ORDER.indexOf(b.sessionType));

  return NextResponse.json(points);
}
