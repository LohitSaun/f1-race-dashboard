import { z } from "zod";
import type { AgentTool } from "./types";
import { getSessionInfo } from "./getSessionInfo";
import { getDrivers } from "./getDrivers";
import { getLapTimes } from "./getLapTimes";
import { getTyreStints } from "./getTyreStints";
import { getPitStops } from "./getPitStops";
import { getPositions } from "./getPositions";
import { getRaceControl } from "./getRaceControl";
import { getWeather } from "./getWeather";

/** Every tool the race-engineer agent can call. Add a new tool by adding it to this list. */
export const tools: AgentTool[] = [
  getSessionInfo,
  getDrivers,
  getLapTimes,
  getTyreStints,
  getPitStops,
  getPositions,
  getRaceControl,
  getWeather,
];

const toolsByName = new Map(tools.map((t) => [t.name, t]));

/**
 * The tool list in the OpenAI "tools" format (which OpenRouter uses). Zod turns each input
 * schema into the JSON Schema the model reads to know what arguments to send.
 */
export function getOpenAITools() {
  return tools.map((t) => {
    const parameters = z.toJSONSchema(t.inputSchema) as Record<string, unknown>;
    delete parameters.$schema; // some providers reject this key
    return {
      type: "function" as const,
      function: { name: t.name, description: t.description, parameters },
    };
  });
}

/**
 * Validate the arguments, then run the tool. Failures (unknown tool, bad arguments, OpenF1
 * errors, missing data) throw an Error with a readable message — the agent loop feeds that
 * message back to the model as the tool result so it can correct itself.
 */
export async function executeTool(name: string, input: unknown): Promise<unknown> {
  const tool = toolsByName.get(name);
  if (!tool) {
    throw new Error(`Unknown tool "${name}". Available tools: ${tools.map((t) => t.name).join(", ")}`);
  }
  const parsed = tool.inputSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`);
    throw new Error(`Invalid arguments for ${name}: ${issues.join("; ")}`);
  }
  return tool.execute(parsed.data);
}
