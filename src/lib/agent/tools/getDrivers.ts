import { z } from "zod";
import { defineTool, sessionKeyField } from "./types";
import { getDriverLabels } from "./helpers";

export const getDrivers = defineTool({
  name: "getDrivers",
  description:
    "List every driver in a session with their name, 3-letter acronym, team and car number. " +
    "Call this first whenever the question names a driver, because all the other tools take a " +
    "driverNumber, not a name.",
  inputSchema: z.object({ sessionKey: sessionKeyField }),
  async execute({ sessionKey }) {
    const labels = await getDriverLabels(sessionKey);
    if (labels.size === 0) throw new Error(`No drivers found for session_key ${sessionKey}`);
    return {
      drivers: [...labels.values()]
        .sort((a, b) => a.driverNumber - b.driverNumber)
        .map((d) => ({
          driverNumber: d.driverNumber,
          name: d.name,
          acronym: d.acronym,
          team: d.team,
        })),
    };
  },
});
