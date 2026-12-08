import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField } from "./types";
import { getDriverLabels } from "./helpers";
import { buildNameMap, summariseRaceControl } from "./raceControlSummary";

export const getRaceControl = defineTool({
  name: "getRaceControl",
  description:
    "What race control did, in lap order, ranked by importance: safety cars / virtual safety cars " +
    "(VSC), red flags and restarts, penalties and collisions, investigations, noted incidents. " +
    "Yellow flags are summarised one line per lap, and track-limit lap deletions are listed per " +
    "driver. Each event has its lap number, and drivers are given by full name. Routine messages (DRS, pit exit, grip, weather) are " +
    "left out. Use it to explain sudden pace or position changes (a safety car bunching the field, " +
    "a red-flag restart, a penalty). If the result says items were omitted, call again with " +
    "fromLap/toLap to look at a specific stretch.",
  inputSchema: z
    .object({
      sessionKey: sessionKeyField,
      fromLap: z.number().int().positive().optional().describe("First lap to include"),
      toLap: z.number().int().positive().optional().describe("Last lap to include"),
    })
    .refine((v) => v.fromLap == null || v.toLap == null || v.fromLap <= v.toLap, {
      message: "fromLap must be less than or equal to toLap",
    }),
  async execute({ sessionKey, fromLap, toLap }) {
    const [events, labels] = await Promise.all([
      openf1Agent.getRaceControl({ session_key: sessionKey }),
      // Driver names are a nicety: if this lookup fails, still return the race control events.
      getDriverLabels(sessionKey).catch(() => null),
    ]);
    if (events.length === 0) throw new Error(`No race control messages found for session ${sessionKey}`);
    const names = labels ? buildNameMap([...labels.values()]) : undefined;
    return summariseRaceControl(events, { fromLap, toLap }, names);
  },
});
