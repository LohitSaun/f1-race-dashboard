import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const session = await prisma.session.findUnique({
    where: { id },
    include: {
      raceWeekend: {
        select: { id: true, year: true, round: true, circuitName: true, country: true },
      },
      drivers: {
        select: {
          id: true,
          driverNumber: true,
          fullName: true,
          teamName: true,
          teamColor: true,
          headshotUrl: true,
        },
        orderBy: { driverNumber: "asc" },
      },
      aiSummary: true,
    },
  });

  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json(session);
}
