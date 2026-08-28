import { z } from "zod";

const SessionTime = z.object({ date: z.string(), time: z.string() }).optional();

export const JolpicaRace = z.object({
  season: z.string(),
  round: z.string(),
  raceName: z.string(),
  date: z.string(),
  time: z.string().optional(),
  Circuit: z.object({
    circuitId: z.string(),
    circuitName: z.string(),
    Location: z.object({
      lat: z.string(),
      long: z.string(),
      locality: z.string(),
      country: z.string(),
    }),
  }),
  FirstPractice: SessionTime,
  SecondPractice: SessionTime,
  ThirdPractice: SessionTime,
  Qualifying: SessionTime,
  Sprint: SessionTime,
  SprintQualifying: SessionTime,
});
export type JolpicaRace = z.infer<typeof JolpicaRace>;

export const JolpicaRaceTableResponse = z.object({
  MRData: z.object({
    RaceTable: z.object({
      season: z.string(),
      Races: z.array(JolpicaRace),
    }),
  }),
});
