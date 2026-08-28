import { z } from "zod";

export const ChatRequest = z.object({
  question: z.string().min(1).max(2000),
});
export type ChatRequest = z.infer<typeof ChatRequest>;
