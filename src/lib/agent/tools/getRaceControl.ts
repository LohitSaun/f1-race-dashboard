import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField } from "./types";
import { getDriverLabels, labelOf } from "./helpers";

const MAX_EVENTS = 40;

// Flags worth reporting. Blue/green/clear flags and DRS/pit-exit chatter are noise for
// "what happened in the race" questions, so they're dropped.
const KEEP_FLAGS = new Set(["RED", "YELLOW", "DOUBLE YELLOW", "BLACK", "BLACK AND WHITE", "CHEQUERED"]);
const KEEP_MESSAGE = /PENALT|INVESTIGAT|INCIDENT|NOTED|COLLISION|SAFETY CAR|VSC|RESTART|RED FLAG|STOP\/GO|DRIVE THROUGH|DISQUALIF/i;

export const getRaceControl = defineTool({
  name: "getRaceControl",
  description:
    "Race control events in lap order: safety cars / virtual safety cars, red and yellow flags, " +
    "incidents under investigation, and penalties, each with the lap number. Routine messages " +
    "(DRS, pit exit, weather risk) are filtered out. Use it to explain sudden pace or position " +
    "changes (e.g. a safety car bunching the field or a pit-stop gamble).",
  inputSchema: z.object({ sessionKey: sessionKeyField }),
  async execute({ sessionKey }) {
    const [labels, events] = await Promise.all([
      getDriverLabels(sessionKey),
      openf1Agent.getRaceControl({ session_key: sessionKey }),
    ]);
    if (events.length === 0) throw new Error(`No race control messages found for session ${sessionKey}`);

    const interesting = events
      .filter(
        (e) =>
          e.category === "SafetyCar" ||
          (e.flag != null && KEEP_FLAGS.has(e.flag)) ||
          (e.message != null && KEEP_MESSAGE.test(e.message))
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    // Collapse repeats (OpenF1 often logs the same sector flag several times in a row).
    const deduped = interesting.filter(
      (e, i) =>
        i === 0 ||
        e.message !== interesting[i - 1].message ||
        e.lap_number !== interesting[i - 1].lap_number
    );

    return {
      totalMessages: events.length,
      safetyCarMessages: events.filter((e) => e.category === "SafetyCar").length,
      events: deduped.slice(0, MAX_EVENTS).map((e) => ({
        lap: e.lap_number ?? null,
        type: e.category ?? null,
        flag: e.flag ?? null,
        driver: e.driver_number != null ? labelOf(labels, e.driver_number) : null,
        message: e.message ?? null,
      })),
      omitted: Math.max(0, deduped.length - MAX_EVENTS),
    };
  },
});
