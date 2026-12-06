import { z } from "zod";

export const OpenF1Session = z.object({
  session_key: z.number(),
  session_type: z.string(), // "Practice" | "Qualifying" | "Race"
  session_name: z.string(), // "Practice 1" | "Qualifying" | "Race" | etc
  date_start: z.string(),
  date_end: z.string(),
  meeting_key: z.number(),
  circuit_short_name: z.string(),
  country_name: z.string(),
  location: z.string(),
  year: z.number(),
});
export type OpenF1Session = z.infer<typeof OpenF1Session>;

export const OpenF1Meeting = z.object({
  meeting_key: z.number(),
  meeting_name: z.string(),
  circuit_short_name: z.string(),
  country_name: z.string(),
  location: z.string(),
  date_start: z.string(),
  date_end: z.string(),
  year: z.number(),
});
export type OpenF1Meeting = z.infer<typeof OpenF1Meeting>;

export const OpenF1Driver = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  driver_number: z.number(),
  broadcast_name: z.string().nullish(),
  full_name: z.string(),
  name_acronym: z.string().nullish(),
  team_name: z.string(),
  team_colour: z.string().nullish(),
  headshot_url: z.string().nullish(),
  country_code: z.string().nullish(),
});
export type OpenF1Driver = z.infer<typeof OpenF1Driver>;

export const OpenF1Lap = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  driver_number: z.number(),
  lap_number: z.number(),
  date_start: z.string().nullish(),
  duration_sector_1: z.number().nullish(),
  duration_sector_2: z.number().nullish(),
  duration_sector_3: z.number().nullish(),
  lap_duration: z.number().nullish(),
  is_pit_out_lap: z.boolean().nullish(),
  st_speed: z.number().nullish(),
});
export type OpenF1Lap = z.infer<typeof OpenF1Lap>;

export const OpenF1Stint = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  driver_number: z.number(),
  stint_number: z.number(),
  // Nullable in practice: a driver who retires/crashes before completing a lap (e.g. a
  // first-lap incident) can have a stint with no lap boundaries recorded.
  lap_start: z.number().nullish(),
  lap_end: z.number().nullish(),
  // Also nullable — same incomplete-stint cases as lap_start/lap_end above.
  compound: z.string().nullish(),
  tyre_age_at_start: z.number().nullish(),
});
export type OpenF1Stint = z.infer<typeof OpenF1Stint>;

export const OpenF1CarData = z.object({
  date: z.string(),
  session_key: z.number(),
  driver_number: z.number(),
  speed: z.number().nullish(),
  throttle: z.number().nullish(),
  brake: z.number().nullish(),
  rpm: z.number().nullish(),
  n_gear: z.number().nullish(),
  drs: z.number().nullish(),
});
export type OpenF1CarData = z.infer<typeof OpenF1CarData>;

export const OpenF1Position = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  driver_number: z.number(),
  date: z.string(),
  position: z.number(),
});
export type OpenF1Position = z.infer<typeof OpenF1Position>;

export const OpenF1Weather = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  date: z.string(),
  air_temperature: z.number().nullish(),
  track_temperature: z.number().nullish(),
  humidity: z.number().nullish(),
  rainfall: z.number().nullish(),
  wind_speed: z.number().nullish(),
});
export type OpenF1Weather = z.infer<typeof OpenF1Weather>;

export const OpenF1Pit = z.object({
  date: z.string(),
  session_key: z.number(),
  driver_number: z.number(),
  lap_number: z.number().nullish(),
  // pit_duration = full pit-lane time; stop_duration = stationary time (often null for older data).
  pit_duration: z.number().nullish(),
  stop_duration: z.number().nullish(),
  lane_duration: z.number().nullish(),
});
export type OpenF1Pit = z.infer<typeof OpenF1Pit>;

export const OpenF1RaceControl = z.object({
  date: z.string(),
  session_key: z.number(),
  driver_number: z.number().nullish(), // null for messages that aren't about one driver
  lap_number: z.number().nullish(),
  category: z.string().nullish(), // "Flag" | "SafetyCar" | "Drs" | "Other" | ...
  flag: z.string().nullish(),
  scope: z.string().nullish(), // "Track" | "Sector" | "Driver"
  sector: z.number().nullish(),
  message: z.string().nullish(),
});
export type OpenF1RaceControl = z.infer<typeof OpenF1RaceControl>;

export const OpenF1Interval = z.object({
  meeting_key: z.number(),
  session_key: z.number(),
  driver_number: z.number(),
  date: z.string(),
  gap_to_leader: z.union([z.number(), z.string()]).nullish(),
  interval: z.union([z.number(), z.string()]).nullish(),
});
export type OpenF1Interval = z.infer<typeof OpenF1Interval>;
