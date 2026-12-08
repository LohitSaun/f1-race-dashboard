import type { OpenF1RaceControl } from "@/lib/openf1/types";

// Turns the raw race-control log (hundreds of messages) into a small, useful summary.
// This is pure logic with no network or database access, so it can be tested with fake events.
//
// Why it ranks instead of just taking the first N: a race log starts with a burst of lap-1 flag
// messages. Keeping "the first 40 in time order" filled the cap with that burst and dropped
// the red flag, the safety cars and the penalties that came later. So events are ranked by how
// much they explain the race, the best ones are kept, and only then re-sorted into time order.

export const MAX_EVENTS = 40;
const MAX_TRACK_LIMIT_DRIVERS = 12;

// Chatter that never explains a result. "SAFETY CAR LIGHTS ON" is the formation-lap light check,
// not a real safety car, so it must not be counted as one.
const NOISE =
  /SAFETY CAR LIGHTS|PIT EXIT|OVERTAKE|DRS|GRIP|AWNINGS|RISK OF RAIN|STANDING START|SESSION STARTED|SESSION FINISHED|PASS HOLDERS|RACE START|RESUMPTION ORDER/i;
// Rank 1: race-defining. Safety car / VSC, red flag, restarts.
const RACE_DEFINING = /RED FLAG|RACE SUSPENDED|RACE WILL RESUME|SESSION ABORTED|SAFETY CAR|VSC|RESTART/i;
// Rank 2: outcomes that change results. Penalties, collisions, investigations.
const OUTCOMES =
  /PENALT|DISQUALIF|STOP\/GO|DRIVE THROUGH|COLLISION|UNDER INVESTIGATION|INVESTIGATED AFTER/i;
// Rank 3: context. Noted incidents, stewards' "no further action", track conditions.
const CONTEXT =
  /INCIDENT|NOTED|REVIEWED|RECOVERY VEHICLE|MARSHALS|SLIPPERY|DEBRIS|EXTRA FORMATION/i;
const TRACK_LIMITS = /TRACK LIMITS/i;
const YELLOWS = new Set(["YELLOW", "DOUBLE YELLOW"]);

export interface RaceControlEvent {
  lap: number | null;
  type: string | null;
  flag: string | null;
  message: string | null;
}

export interface RaceControlSummary {
  totalMessages: number;
  /** Real safety car / VSC messages (OpenF1's "SafetyCar" category). */
  safetyCarMessages: number;
  /** How many sector yellow / double-yellow messages there were. They are summarised per lap. */
  yellowFlagMessages: number;
  events: RaceControlEvent[];
  /** Events that were ranked too low to fit under the cap. */
  omitted: number;
  /** Laps invalidated for track limits, per driver. */
  trackLimitDeletions: Array<{ driver: string; count: number; laps: number[] }>;
  omittedNote?: string;
}

/** "Max VERSTAPPEN" (how OpenF1 writes it) -> "Max Verstappen". */
function titleCaseName(name: string): string {
  return name
    .split(" ")
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ");
}

/**
 * acronym -> full name, e.g. "LIN" -> "Arvid Lindblad". The race log only carries 3-letter codes
 * like "(LIN)", and a model asked to expand those from memory sometimes picks the wrong driver
 * (it once turned ALB into Alonso, who is ALO). So we do the expansion here, from the session's
 * real driver list, and the model never has to guess.
 */
export function buildNameMap(drivers: Array<{ acronym: string; name: string }>): Map<string, string> {
  return new Map(drivers.map((d) => [d.acronym, titleCaseName(d.name)]));
}

/** Shorten a message (drop "FIA STEWARDS:" and "(15:04:49)" clock times) and spell out driver codes. */
function tidy(message: string, names?: Map<string, string>): string {
  return message
    .replace(/^FIA STEWARDS:\s*/i, "")
    .replace(/\s*\(\d{1,2}:\d{2}:\d{2}\)/g, "")
    .replace(/\(([A-Z]{3})\)/g, (whole, code: string) => (names?.has(code) ? `(${names.get(code)})` : whole))
    .trim();
}

export function summariseRaceControl(
  all: OpenF1RaceControl[],
  range: { fromLap?: number; toLap?: number } = {},
  names?: Map<string, string>
): RaceControlSummary {
  const inRange = all.filter(
    (e) =>
      range.fromLap == null && range.toLap == null
        ? true
        : e.lap_number != null &&
          (range.fromLap == null || e.lap_number >= range.fromLap) &&
          (range.toLap == null || e.lap_number <= range.toLap)
  );

  type Candidate = { rank: number; date: string; event: RaceControlEvent };
  const candidates: Candidate[] = [];
  const seen = new Set<string>(); // OpenF1 often logs the same message twice
  const yellowByLap = new Map<number | string, { date: string; flag: Set<string>; sectors: Set<number>; n: number }>();
  const trackLimits = new Map<string, { count: number; laps: number[] }>();
  let yellowFlagMessages = 0;

  for (const e of inRange) {
    const message = e.message ?? "";

    // Sector yellows: dozens per race, so summarise per lap instead of listing each one.
    if (e.flag != null && YELLOWS.has(e.flag)) {
      yellowFlagMessages++;
      const key = e.lap_number ?? "?";
      const g = yellowByLap.get(key) ?? { date: e.date, flag: new Set<string>(), sectors: new Set<number>(), n: 0 };
      g.flag.add(e.flag);
      if (e.sector != null) g.sectors.add(e.sector);
      g.n++;
      yellowByLap.set(key, g);
      continue;
    }

    if (NOISE.test(message)) continue;

    // "CAR 27 (HUL) TIME 1:23.646 DELETED - TRACK LIMITS AT TURN 3 LAP 5": count per driver.
    if (TRACK_LIMITS.test(message)) {
      const abbr = message.match(/\(([A-Z]{3})\)/)?.[1];
      const who = abbr ? (names?.get(abbr) ?? abbr) : e.driver_number != null ? `#${e.driver_number}` : "unknown";
      const offenceLap = Number(message.match(/TRACK LIMITS AT TURN \d+ LAP (\d+)/i)?.[1] ?? e.lap_number);
      const t = trackLimits.get(who) ?? { count: 0, laps: [] };
      t.count++;
      if (Number.isFinite(offenceLap)) t.laps.push(offenceLap);
      trackLimits.set(who, t);
      continue;
    }

    let rank: number | null = null;
    if (e.category === "SafetyCar" || e.flag === "RED" || e.flag === "CHEQUERED" || RACE_DEFINING.test(message)) {
      rank = 1;
    } else if (OUTCOMES.test(message)) {
      rank = 2;
    } else if (e.flag === "BLACK" || e.flag === "BLACK AND WHITE" || CONTEXT.test(message)) {
      rank = 3;
    }
    if (rank == null) continue;

    const text = tidy(message, names) || (e.flag ? `${e.flag} FLAG` : "");
    const key = `${e.lap_number}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({
      rank,
      date: e.date,
      event: { lap: e.lap_number ?? null, type: e.category ?? null, flag: e.flag ?? null, message: text },
    });
  }

  // Rank 4: one line per lap for the yellow flags.
  for (const [lap, g] of yellowByLap) {
    const sectors = [...g.sectors].sort((a, b) => a - b);
    const shown = sectors.slice(0, 8).join(", ") + (sectors.length > 8 ? ", …" : "");
    candidates.push({
      rank: 4,
      date: g.date,
      event: {
        lap: typeof lap === "number" ? lap : null,
        type: "Flag",
        flag: [...g.flag].sort().join(" / "),
        message: `${g.n} yellow/double-yellow flag message(s)` + (sectors.length ? ` in track sectors ${shown}` : ""),
      },
    });
  }

  // Keep the most important events, then show them in the order they happened.
  const kept = [...candidates]
    .sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date))
    .slice(0, MAX_EVENTS)
    .sort((a, b) => a.date.localeCompare(b.date));
  const omitted = candidates.length - kept.length;

  const drivers = [...trackLimits.entries()]
    .map(([driver, t]) => ({ driver, count: t.count, laps: [...t.laps].sort((a, b) => a - b) }))
    .sort((a, b) => b.count - a.count || a.driver.localeCompare(b.driver));

  return {
    totalMessages: inRange.length,
    safetyCarMessages: inRange.filter((e) => e.category === "SafetyCar").length,
    yellowFlagMessages,
    events: kept.map((k) => k.event),
    omitted,
    trackLimitDeletions: drivers.slice(0, MAX_TRACK_LIMIT_DRIVERS),
    ...(omitted > 0
      ? {
          omittedNote:
            "The lowest-ranked items (routine incident notes, yellow-flag summaries) did not fit. " +
            "Call again with fromLap/toLap to see a specific stretch of the race.",
        }
      : {}),
  };
}
