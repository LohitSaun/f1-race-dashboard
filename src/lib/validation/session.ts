import { z } from "zod";

export const LapsQuery = z.object({
  driverId: z.string().optional(),
  lapMin: z.coerce.number().int().positive().optional(),
  lapMax: z.coerce.number().int().positive().optional(),
});
export type LapsQuery = z.infer<typeof LapsQuery>;

export const TelemetryQuery = z.object({
  driverIds: z
    .string()
    .min(1)
    .transform((s) => s.split(",").filter(Boolean)),
  lap: z.coerce.number().int().positive(),
});
export type TelemetryQuery = z.infer<typeof TelemetryQuery>;
