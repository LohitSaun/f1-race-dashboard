import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField, driverNumberField } from "./types";
import { assertDriverInSession, getDriverLabels, labelOf } from "./helpers";

export const getTyreStints = defineTool({
  name: "getTyreStints",
  description:
    "Tyre strategy: for each driver (or one driver if driverNumber is given), the list of stints " +
    "with tyre compound, lap range, and tyre age at the start of the stint. Use it to compare " +
    "strategies, find who was on older/different tyres at a given lap, or spot an undercut.",
  inputSchema: z.object({
    sessionKey: sessionKeyField,
    driverNumber: driverNumberField.optional().describe("Omit to get every driver"),
  }),
  async execute({ sessionKey, driverNumber }) {
    const [labels, stints] = await Promise.all([
      getDriverLabels(sessionKey),
      openf1Agent.getStints({ session_key: sessionKey }),
    ]);
    if (driverNumber != null) assertDriverInSession(labels, driverNumber, sessionKey);

    const byDriver = new Map<number, typeof stints>();
    for (const s of stints) {
      if (driverNumber != null && s.driver_number !== driverNumber) continue;
      byDriver.set(s.driver_number, [...(byDriver.get(s.driver_number) ?? []), s]);
    }
    if (byDriver.size === 0) throw new Error(`No tyre stint data found for session ${sessionKey}`);

    return {
      drivers: [...byDriver.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([num, list]) => ({
          driver: labelOf(labels, num),
          driverNumber: num,
          stints: list
            .sort((a, b) => a.stint_number - b.stint_number)
            .map((s) => ({
              stint: s.stint_number,
              compound: s.compound ?? "UNKNOWN",
              laps: `${s.lap_start ?? "?"}-${s.lap_end ?? "end"}`,
              tyreAgeAtStart: s.tyre_age_at_start ?? 0,
            })),
        })),
    };
  },
});
