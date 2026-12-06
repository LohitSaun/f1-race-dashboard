import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField, driverNumberField } from "./types";
import { assertDriverInSession, getDriverLabels, getSessionLaps, labelOf } from "./helpers";

const MAX_CHANGES = 40;

type LapStarts = { lap: number; startMs: number }[];

/** Which lap was the driver on at time `ms`? 0 = before lap 1 started (grid / formation lap). */
function lapAt(starts: LapStarts, ms: number): number {
  let lap = 0;
  for (const s of starts) {
    if (s.startMs <= ms) lap = s.lap;
    else break;
  }
  return lap;
}

export const getPositions = defineTool({
  name: "getPositions",
  description:
    "Race position changes. With driverNumber: that driver's start position, finish position, " +
    "worst position, and each lap where their position changed (e.g. lap 23: P4 -> P7). " +
    "Without driverNumber: start/finish/net change/worst position for the whole field. " +
    "Combine with getPitStops, getTyreStints and getRaceControl to explain WHY positions changed. " +
    "Positions are mapped to lap numbers from lap start times, so lap numbers are approximate " +
    "by up to one lap.",
  inputSchema: z.object({
    sessionKey: sessionKeyField,
    driverNumber: driverNumberField.optional().describe("Omit for the whole field"),
  }),
  async execute({ sessionKey, driverNumber }) {
    const [labels, positions, laps] = await Promise.all([
      getDriverLabels(sessionKey),
      openf1Agent.getPosition({ session_key: sessionKey }),
      getSessionLaps(sessionKey),
    ]);
    if (driverNumber != null) assertDriverInSession(labels, driverNumber, sessionKey);
    if (positions.length === 0) throw new Error(`No position data found for session ${sessionKey}`);

    // Lap start times per driver, used to turn a timestamp into a lap number.
    const lapStarts = new Map<number, LapStarts>();
    for (const l of laps) {
      if (!l.date_start) continue;
      const arr = lapStarts.get(l.driver_number) ?? [];
      arr.push({ lap: l.lap_number, startMs: Date.parse(l.date_start) });
      lapStarts.set(l.driver_number, arr);
    }
    for (const arr of lapStarts.values()) arr.sort((a, b) => a.startMs - b.startMs);

    // Group position records per driver in time order.
    const byDriver = new Map<number, typeof positions>();
    for (const p of positions) {
      byDriver.set(p.driver_number, [...(byDriver.get(p.driver_number) ?? []), p]);
    }
    for (const arr of byDriver.values()) arr.sort((a, b) => a.date.localeCompare(b.date));

    // Collapse a driver's raw records into one change per lap.
    function summarise(num: number) {
      const records = byDriver.get(num) ?? [];
      if (records.length === 0) return null;
      const starts = lapStarts.get(num) ?? [];

      let prev = records[0].position;
      let worst = { position: prev, lap: lapAt(starts, Date.parse(records[0].date)) };
      const perLap = new Map<number, { from: number; to: number }>();
      for (const r of records.slice(1)) {
        if (r.position === prev) continue;
        const lap = lapAt(starts, Date.parse(r.date));
        const existing = perLap.get(lap);
        perLap.set(lap, { from: existing?.from ?? prev, to: r.position });
        if (r.position > worst.position) worst = { position: r.position, lap };
        prev = r.position;
      }
      const changes = [...perLap.entries()]
        .filter(([, c]) => c.from !== c.to)
        .sort((a, b) => a[0] - b[0])
        .map(([lap, c]) => ({ lap, from: c.from, to: c.to }));

      const start = records[0].position;
      const finish = records[records.length - 1].position;
      return { start, finish, net: start - finish, worst, changes };
    }

    if (driverNumber != null) {
      const s = summarise(driverNumber);
      if (!s) throw new Error(`No position data for driver ${driverNumber} in session ${sessionKey}`);
      return {
        driver: labelOf(labels, driverNumber),
        startPosition: s.start,
        finishPosition: s.finish,
        netPositionsGained: s.net, // negative = lost places
        worstPosition: s.worst,
        changes: s.changes.slice(0, MAX_CHANGES), // from/to are race positions (1 = leader)
        changesOmitted: Math.max(0, s.changes.length - MAX_CHANGES),
      };
    }

    return {
      field: [...byDriver.keys()]
        .map((num) => ({ num, s: summarise(num)! }))
        .sort((a, b) => a.s.finish - b.s.finish)
        .map(({ num, s }) => ({
          driver: labelOf(labels, num),
          start: s.start,
          finish: s.finish,
          netGained: s.net,
          worst: s.worst,
        })),
    };
  },
});
