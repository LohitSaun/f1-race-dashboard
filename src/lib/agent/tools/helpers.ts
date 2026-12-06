import { openf1Agent } from "@/lib/openf1/client";

// Shared helpers for the tools. All data goes through `openf1Agent` (cached + rate-limited).
//
// Design choice: tools always fetch the WHOLE session from OpenF1 (one request per endpoint)
// and filter by driver/lap in code. That way the cache key is the same no matter which driver
// the model asks about, so after the first call every later tool call is a free cache hit —
// important with a 30 requests/minute limit.

/** 86.123 -> "1:26.123" */
export function fmtLap(seconds: number | null | undefined): string | null {
  if (seconds == null) return null;
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60000);
  const rest = ((ms % 60000) / 1000).toFixed(3).padStart(6, "0");
  return `${minutes}:${rest}`;
}

export function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface DriverLabel {
  driverNumber: number;
  name: string;
  acronym: string;
  team: string;
}

/** driver_number -> name/acronym/team for a session. */
export async function getDriverLabels(sessionKey: number): Promise<Map<number, DriverLabel>> {
  const drivers = await openf1Agent.getDrivers({ session_key: sessionKey });
  const map = new Map<number, DriverLabel>();
  for (const d of drivers) {
    map.set(d.driver_number, {
      driverNumber: d.driver_number,
      name: d.full_name,
      acronym: d.name_acronym ?? String(d.driver_number),
      team: d.team_name,
    });
  }
  return map;
}

/** Short label for use inside summaries, e.g. "LEC". Falls back to the car number. */
export function labelOf(labels: Map<number, DriverLabel>, driverNumber: number): string {
  return labels.get(driverNumber)?.acronym ?? `#${driverNumber}`;
}

/** Every lap of every driver in the session (one cached request). */
export function getSessionLaps(sessionKey: number) {
  return openf1Agent.getLaps({ session_key: sessionKey });
}

/** Throws a clear error if a driver number isn't in the session — the model can then retry. */
export function assertDriverInSession(
  labels: Map<number, DriverLabel>,
  driverNumber: number,
  sessionKey: number
): void {
  if (labels.size > 0 && !labels.has(driverNumber)) {
    const valid = [...labels.values()].map((d) => `${d.acronym}=${d.driverNumber}`).join(", ");
    throw new Error(
      `Driver number ${driverNumber} is not in session ${sessionKey}. Valid drivers: ${valid}`
    );
  }
}
