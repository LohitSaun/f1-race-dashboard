import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const weekend = await prisma.raceWeekend.findUnique({
    where: { id },
    include: {
      sessions: {
        select: { id: true, type: true, status: true, startTime: true, endTime: true },
        orderBy: { startTime: "asc" },
      },
    },
  });

  if (!weekend) {
    return NextResponse.json({ error: "Weekend not found" }, { status: 404 });
  }

  return NextResponse.json(weekend);
}
