export function formatLapTime(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, "0")}`;
}

export function formatSectorTime(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  return seconds.toFixed(3);
}

export function formatGap(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  if (seconds < 0.0005) return "LEADER";
  return `+${seconds.toFixed(3)}`;
}

export function formatDelta(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const sign = seconds > 0 ? "+" : "";
  return `${sign}${seconds.toFixed(3)}`;
}

export const SESSION_TYPE_LABEL: Record<string, string> = {
  FP1: "Practice 1",
  FP2: "Practice 2",
  FP3: "Practice 3",
  QUALIFYING: "Qualifying",
  SPRINT_QUALIFYING: "Sprint Qualifying",
  SPRINT: "Sprint",
  RACE: "Race",
};

export const COMPOUND_COLOR: Record<string, string> = {
  SOFT: "#e8002d",
  MEDIUM: "#ffd400",
  HARD: "#f0f0f0",
  INTERMEDIATE: "#3ba22f",
  WET: "#0067ad",
  UNKNOWN: "#6b7280",
};
