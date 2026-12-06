// Client-safe mirrors of the Prisma enums/shapes returned by our API routes.
// Kept independent of `@/generated/prisma` so client components never pull in
// the Prisma client bundle (which bundles the query engine binary reference).

export type SessionType =
  | "FP1"
  | "FP2"
  | "FP3"
  | "QUALIFYING"
  | "SPRINT_QUALIFYING"
  | "SPRINT"
  | "RACE";

export type SessionStatus = "SCHEDULED" | "LIVE" | "COMPLETED";

export type TyreCompound = "SOFT" | "MEDIUM" | "HARD" | "INTERMEDIATE" | "WET" | "UNKNOWN";

export type DriverSummary = {
  id: string;
  driverNumber: number;
  fullName: string;
  teamName: string;
  teamColor: string | null;
  headshotUrl?: string | null;
};

export type SessionSummary = {
  id: string;
  type: SessionType;
  status: SessionStatus;
  startTime: string | null;
  endTime?: string | null;
};

export type RaceWeekend = {
  id: string;
  year: number;
  round: number;
  circuitName: string;
  country: string;
  location: string | null;
  startDate: string;
  endDate: string;
  sessions: SessionSummary[];
};

export type SessionDetail = {
  id: string;
  type: SessionType;
  status: SessionStatus;
  startTime: string | null;
  endTime: string | null;
  /** OpenF1's id for this session; the race engineer agent needs it. Null if not linked. */
  openf1SessionKey: number | null;
  raceWeekend: { id: string; year: number; round: number; circuitName: string; country: string };
  drivers: DriverSummary[];
  aiSummary: { summary: string; keyInsights: unknown; generatedAt: string } | null;
};

export type LapRow = {
  id: string;
  driver: DriverSummary;
  lapNumber: number;
  lapTime: number | null;
  sector1Time: number | null;
  sector2Time: number | null;
  sector3Time: number | null;
  compound: TyreCompound | null;
  isPitLap: boolean;
  isPersonalBest: boolean;
  gapToLeader: number | null;
};

export type StintPoint = {
  lapNumber: number;
  tyreAge: number;
  lapTime: number | null;
  deltaFromStintBest: number | null;
};

export type Stint = {
  id: string;
  driver: DriverSummary;
  stintNumber: number;
  compound: TyreCompound;
  lapStart: number;
  lapEnd: number | null;
  tyreAgeAtStart: number;
  points: StintPoint[];
};

export type TelemetryPoint = {
  t: number;
  distance: number;
  speed: number;
  throttle: number | null;
  brake: number | null;
  rpm: number | null;
  drs: number | null;
  gear: number | null;
};

export type TelemetryTrace = {
  driver: DriverSummary;
  lapNumber: number;
  points: TelemetryPoint[];
};

export type TrackEvolutionPoint = {
  sessionId: string;
  sessionType: SessionType;
  bestLapTime: number | null;
  driver: { fullName: string; teamName: string; teamColor: string | null } | null;
};

export type LiveStatus = {
  liveSession:
    | (SessionSummary & {
        raceWeekend: { id: string; circuitName: string; country: string; year: number; round: number };
      })
    | null;
};
