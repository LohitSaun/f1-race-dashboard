import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const weekends = await prisma.raceWeekend.findMany({
    orderBy: { startDate: "desc" },
    include: {
      sessions: {
        select: { id: true, type: true, status: true, startTime: true },
        orderBy: { startTime: "asc" },
      },
    },
  });

  return NextResponse.json(weekends);
}
