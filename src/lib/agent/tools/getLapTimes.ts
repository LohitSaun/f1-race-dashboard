import { z } from "zod";
import { defineTool, sessionKeyField, driverNumberField } from "./types";
import {
  assertDriverInSession,
  fmtLap,
  getDriverLabels,
  getSessionLaps,
  labelOf,
  median,
} from "./helpers";

const BLOCK_SIZE = 5; // laps per "pace block" in the summary
const SLOW_LAP_RATIO = 1.07; // a lap >7% slower than the driver's median is flagged as slow
const MAX_RAW_LAPS = 10; // only return lap-by-lap rows for very small ranges

export const getLapTimes = defineTool({
  name: "getLapTimes",
  description:
    "Summarised lap times for ONE driver: best lap, median clean-lap pace, pace per 5-lap block " +
    "(shows tyre degradation / pace drop-off), pit-out laps, and unusually slow laps (traffic, " +
    "safety car, incident, in-laps). Optionally restrict to fromLap..toLap. Lap-by-lap rows are " +
    "only included when the range is 10 laps or fewer.",
  inputSchema: z
    .object({
      sessionKey: sessionKeyField,
      driverNumber: driverNumberField,
      fromLap: z.number().int().positive().optional().describe("First lap to include"),
      toLap: z.number().int().positive().optional().describe("Last lap to include"),
    })
    .refine((v) => v.fromLap == null || v.toLap == null || v.fromLap <= v.toLap, {
      message: "fromLap must be less than or equal to toLap",
    }),
  async execute({ sessionKey, driverNumber, fromLap, toLap }) {
    const [labels, allLaps] = await Promise.all([
      getDriverLabels(sessionKey),
      getSessionLaps(sessionKey),
    ]);
    assertDriverInSession(labels, driverNumber, sessionKey);

    const laps = allLaps
      .filter((l) => l.driver_number === driverNumber)
      .filter((l) => (fromLap == null || l.lap_number >= fromLap) && (toLap == null || l.lap_number <= toLap))
      .sort((a, b) => a.lap_number - b.lap_number);
    if (laps.length === 0) {
      throw new Error(`No laps found for driver ${driverNumber} in session ${sessionKey} for that lap range`);
    }

    const timed = laps.filter((l) => l.lap_duration != null);
    const clean = timed.filter((l) => !l.is_pit_out_lap);
    const med = median(clean.map((l) => l.lap_duration!));
    const best = timed.reduce<(typeof timed)[number] | null>(
      (b, l) => (b == null || l.lap_duration! < b.lap_duration! ? l : b),
      null
    );

    const slowLaps =
      med == null
        ? []
        : clean
            .filter((l) => l.lap_duration! > med * SLOW_LAP_RATIO)
            .map((l) => ({
              lap: l.lap_number,
              time: fmtLap(l.lap_duration),
              secondsSlowerThanMedian: Math.round((l.lap_duration! - med) * 10) / 10,
            }));

    // Median time per block of 5 laps — robust to the odd slow lap, shows the pace trend.
    const paceBlocks: { laps: string; medianLap: string | null }[] = [];
    const firstLap = laps[0].lap_number;
    for (let start = firstLap; start <= laps[laps.length - 1].lap_number; start += BLOCK_SIZE) {
      const end = start + BLOCK_SIZE - 1;
      const inBlock = clean.filter((l) => l.lap_number >= start && l.lap_number <= end);
      if (inBlock.length === 0) continue;
      paceBlocks.push({
        laps: `${start}-${Math.min(end, laps[laps.length - 1].lap_number)}`,
        medianLap: fmtLap(median(inBlock.map((l) => l.lap_duration!))),
      });
    }

    return {
      driver: labelOf(labels, driverNumber),
      driverNumber,
      lapRange: `${laps[0].lap_number}-${laps[laps.length - 1].lap_number}`,
      lapsInRange: laps.length,
      bestLap: best ? { lap: best.lap_number, time: fmtLap(best.lap_duration) } : null,
      medianCleanLap: fmtLap(med),
      paceBlocks,
      pitOutLaps: laps.filter((l) => l.is_pit_out_lap).map((l) => l.lap_number),
      slowLaps: slowLaps.slice(0, 15),
      slowLapsOmitted: Math.max(0, slowLaps.length - 15),
      laps:
        laps.length <= MAX_RAW_LAPS
          ? laps.map((l) => ({
              lap: l.lap_number,
              time: fmtLap(l.lap_duration),
              s1: l.duration_sector_1 ?? null,
              s2: l.duration_sector_2 ?? null,
              s3: l.duration_sector_3 ?? null,
              pitOut: !!l.is_pit_out_lap,
            }))
          : undefined,
    };
  },
});
