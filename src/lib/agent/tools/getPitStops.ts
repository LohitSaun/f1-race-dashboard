import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField, driverNumberField } from "./types";
import { assertDriverInSession, getDriverLabels, labelOf, round } from "./helpers";

const MAX_STOPS = 60;

export const getPitStops = defineTool({
  name: "getPitStops",
  description:
    "Pit stops in lap order: which lap each driver pitted and how long it took (time in the " +
    "pit lane, and stationary time when available). Omit driverNumber for the whole field. " +
    "Use it to explain position changes caused by pit timing, slow stops, or undercuts.",
  inputSchema: z.object({
    sessionKey: sessionKeyField,
    driverNumber: driverNumberField.optional().describe("Omit to get every driver"),
  }),
  async execute({ sessionKey, driverNumber }) {
    const [labels, pits] = await Promise.all([
      getDriverLabels(sessionKey),
      openf1Agent.getPit({ session_key: sessionKey }),
    ]);
    if (driverNumber != null) assertDriverInSession(labels, driverNumber, sessionKey);

    const stops = pits
      .filter((p) => driverNumber == null || p.driver_number === driverNumber)
      .sort((a, b) => (a.lap_number ?? 0) - (b.lap_number ?? 0) || a.date.localeCompare(b.date));

    return {
      totalStops: stops.length,
      stops: stops.slice(0, MAX_STOPS).map((p) => ({
        driver: labelOf(labels, p.driver_number),
        lap: p.lap_number ?? null,
        pitLaneSeconds: p.pit_duration != null ? round(p.pit_duration) : null,
        stationarySeconds: p.stop_duration != null ? round(p.stop_duration) : null,
      })),
      omitted: Math.max(0, stops.length - MAX_STOPS),
      note: stops.length === 0 ? "No pit stops recorded (normal for non-race sessions)." : undefined,
    };
  },
});
