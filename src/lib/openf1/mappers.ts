import { SessionType, TyreCompound } from "@/generated/prisma/enums";

/** Maps OpenF1's `session_name` (e.g. "Practice 1", "Qualifying", "Race") to our enum. */
export function mapSessionType(sessionName: string): SessionType | null {
  const normalized = sessionName.trim().toLowerCase();
  switch (normalized) {
    case "practice 1":
      return SessionType.FP1;
    case "practice 2":
      return SessionType.FP2;
    case "practice 3":
      return SessionType.FP3;
    case "qualifying":
      return SessionType.QUALIFYING;
    case "sprint qualifying":
    case "sprint shootout":
      return SessionType.SPRINT_QUALIFYING;
    case "sprint":
      return SessionType.SPRINT;
    case "race":
      return SessionType.RACE;
    default:
      return null;
  }
}

export function mapCompound(compound: string | null | undefined): TyreCompound {
  switch ((compound ?? "").toUpperCase()) {
    case "SOFT":
      return TyreCompound.SOFT;
    case "MEDIUM":
      return TyreCompound.MEDIUM;
    case "HARD":
      return TyreCompound.HARD;
    case "INTERMEDIATE":
      return TyreCompound.INTERMEDIATE;
    case "WET":
      return TyreCompound.WET;
    default:
      return TyreCompound.UNKNOWN;
  }
}

/**
 * OpenF1 car_data has no distance field, only speed samples over time.
 * Integrate speed (km/h) over elapsed time to derive cumulative distance (m),
 * which is what the speed-vs-distance trace chart needs.
 */
export function integrateDistance(
  samples: { date: string; speed?: number | null }[]
): { t: number; distance: number; speed: number }[] {
  if (samples.length === 0) return [];

  const sorted = [...samples].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const t0 = new Date(sorted[0].date).getTime();

  let distance = 0;
  let prevT = t0;
  let prevSpeed = sorted[0].speed ?? 0;

  return sorted.map((s, i) => {
    const t = new Date(s.date).getTime();
    const speed = s.speed ?? 0;
    if (i > 0) {
      const dtSeconds = (t - prevT) / 1000;
      const avgSpeedKmh = (speed + prevSpeed) / 2;
      distance += avgSpeedKmh * (1000 / 3600) * dtSeconds;
      prevT = t;
      prevSpeed = speed;
    }
    return { t: t - t0, distance, speed };
  });
}
