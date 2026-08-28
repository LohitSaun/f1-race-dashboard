import { prisma } from "@/lib/prisma";
import { SESSION_TYPE_LABEL } from "@/lib/format";

/**
 * Builds a compact, human-readable digest of a session's stored laps/stints for the AI
 * Race Engineer prompts — never the raw per-sample telemetry, which would blow the context
 * budget for no benefit (the model reasons about lap times and stints, not raw speed traces).
 */
export async function buildSessionContext(sessionId: string): Promise<string> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: {
      raceWeekend: true,
      drivers: { orderBy: { driverNumber: "asc" } },
    },
  });
  if (!session) throw new Error(`Session ${sessionId} not found`);

  const [laps, stints] = await Promise.all([
    prisma.lap.findMany({ where: { sessionId }, orderBy: [{ driverId: "asc" }, { lapNumber: "asc" }] }),
    prisma.tyreStint.findMany({ where: { sessionId }, orderBy: [{ driverId: "asc" }, { stintNumber: "asc" }] }),
  ]);

  const lapsByDriver = new Map<string, typeof laps>();
  for (const lap of laps) {
    const arr = lapsByDriver.get(lap.driverId) ?? [];
    arr.push(lap);
    lapsByDriver.set(lap.driverId, arr);
  }
  const stintsByDriver = new Map<string, typeof stints>();
  for (const stint of stints) {
    const arr = stintsByDriver.get(stint.driverId) ?? [];
    arr.push(stint);
    stintsByDriver.set(stint.driverId, arr);
  }

  // Approximate finishing order for race-type sessions from cumulative lap time —
  // official position isn't ingested (OpenF1's /position endpoint isn't modeled).
  const cumulativeByDriver = new Map<string, number>();
  for (const lap of laps) {
    if (lap.lapTime == null) continue;
    cumulativeByDriver.set(lap.driverId, (cumulativeByDriver.get(lap.driverId) ?? 0) + lap.lapTime);
  }
  const rankedDriverIds = [...cumulativeByDriver.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([driverId]) => driverId);

  const lines: string[] = [];
  lines.push(
    `Session: ${SESSION_TYPE_LABEL[session.type] ?? session.type} — ${session.raceWeekend.circuitName}, ${session.raceWeekend.country} (${session.raceWeekend.year} Round ${session.raceWeekend.round})`
  );
  lines.push("");
  lines.push(
    "Per-driver summary (approximate order = cumulative time rank, only meaningful for the Race):"
  );

  const orderedDrivers = [...session.drivers].sort((a, b) => {
    const ra = rankedDriverIds.indexOf(a.id);
    const rb = rankedDriverIds.indexOf(b.id);
    if (ra === -1 && rb === -1) return a.driverNumber - b.driverNumber;
    if (ra === -1) return 1;
    if (rb === -1) return -1;
    return ra - rb;
  });

  for (const [i, driver] of orderedDrivers.entries()) {
    const driverLaps = (lapsByDriver.get(driver.id) ?? []).filter((l) => l.lapTime != null);
    const driverStints = stintsByDriver.get(driver.id) ?? [];
    if (driverLaps.length === 0) continue;

    const bestLap = driverLaps.reduce((min, l) => (l.lapTime! < min ? l.lapTime! : min), Infinity);
    const pitCount = (lapsByDriver.get(driver.id) ?? []).filter((l) => l.isPitLap).length;

    const stintSummary = driverStints
      .map((s) => {
        const stintLaps = driverLaps.filter(
          (l) => l.lapNumber >= s.lapStart && (s.lapEnd == null || l.lapNumber <= s.lapEnd)
        );
        if (stintLaps.length === 0) return `${s.compound} (no clean laps)`;
        const first = stintLaps[0].lapTime!;
        const last = stintLaps[stintLaps.length - 1].lapTime!;
        const degradation = last - first;
        return `${s.compound} laps ${s.lapStart}-${s.lapEnd ?? "?"} (${stintLaps.length} laps, first ${first.toFixed(3)}s, last ${last.toFixed(3)}s, drift ${degradation >= 0 ? "+" : ""}${degradation.toFixed(3)}s)`;
      })
      .join("; ");

    lines.push(
      `${i + 1}. ${driver.fullName} (#${driver.driverNumber}, ${driver.teamName}): ` +
        `${driverLaps.length} laps, best ${bestLap.toFixed(3)}s, ${pitCount} pit lap(s). ` +
        (stintSummary ? `Stints: ${stintSummary}.` : "No stint data.")
    );
  }

  return lines.join("\n");
}
