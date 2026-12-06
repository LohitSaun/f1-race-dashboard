import { z } from "zod";

/**
 * The shape every agent tool has. The LLM only ever sees `name`, `description` and the JSON
 * form of `inputSchema` — it decides when to call a tool and with what arguments. We then
 * validate those arguments with the same Zod schema and run `execute`.
 */
export interface AgentTool<S extends z.ZodType = z.ZodType> {
  name: string;
  /** Written for the model: what it returns, when to use it, what the arguments mean. */
  description: string;
  inputSchema: S;
  /** Must return small, summarised JSON-serialisable data — never raw API rows. */
  execute(input: z.infer<S>): Promise<unknown>;
}

/** Identity helper whose only job is to give each tool file full type inference. */
export function defineTool<S extends z.ZodType>(tool: AgentTool<S>): AgentTool<S> {
  return tool;
}

/** Reusable input field: an OpenF1 session_key (e.g. 9839 = Abu Dhabi 2025 race). */
export const sessionKeyField = z
  .number()
  .int()
  .positive()
  .describe("OpenF1 session_key, e.g. 9839 for the 2025 Abu Dhabi Grand Prix race");

export const driverNumberField = z
  .number()
  .int()
  .positive()
  .describe("Driver's car number (use getDrivers to look it up from a name), e.g. 16 for Leclerc");
