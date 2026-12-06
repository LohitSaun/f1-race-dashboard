import { z } from "zod";

export const RaceEngineerRequest = z.object({
  question: z.string().trim().min(1).max(2000),
  sessionKey: z.number().int().positive(),
});
export type RaceEngineerRequest = z.infer<typeof RaceEngineerRequest>;
