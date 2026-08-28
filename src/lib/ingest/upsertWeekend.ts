import { prisma } from "@/lib/prisma";
import { jolpica } from "@/lib/jolpica/client";
import { openf1 } from "@/lib/openf1/client";
import { mapSessionType } from "@/lib/openf1/mappers";
import type { OpenF1Session } from "@/lib/openf1/types";

/**
 * Ensures a RaceWeekend + its Sessions exist for the given OpenF1 meeting_key,
 * enriched with calendar metadata (country, circuit) from Jolpica where OpenF1's
 * session list doesn't carry it directly. Safe to call repeatedly (upsert).
 */
export async function upsertWeekendFromOpenF1Sessions(sessions: OpenF1Session[]) {
  if (sessions.length === 0) return null;

  const first = sessions[0];
  const year = first.year;

  let round: number | null = null;
  try {
    const calendar = await jolpica.getSeasonCalendar(year);
    // Jolpica's circuitName ("Circuit de Monaco") often doesn't share words with OpenF1's
    // circuit_short_name ("Monte Carlo") — that's the locality instead. Country is an exact,
    // reliable match; when a country hosts multiple rounds in a season (US, Italy, ...), break
    // ties by whichever round's date is closest to this weekend's.
    const sameCountry = calendar.filter(
      (r) => r.Circuit.Location.country.toLowerCase() === first.country_name.toLowerCase()
    );
    const candidates = sameCountry.length > 0 ? sameCountry : calendar;
    const weekendTime = new Date(first.date_start).getTime();
    const match = candidates.reduce<(typeof candidates)[number] | null>((closest, r) => {
      const dist = Math.abs(new Date(r.date).getTime() - weekendTime);
      const closestDist = closest ? Math.abs(new Date(closest.date).getTime() - weekendTime) : Infinity;
      return dist < closestDist ? r : closest;
    }, null);
    round = match ? Number(match.round) : null;
  } catch {
    round = null;
  }

  const startDate = sessions.reduce(
    (min, s) => (new Date(s.date_start) < new Date(min) ? s.date_start : min),
    first.date_start
  );
  const endDate = sessions.reduce(
    (max, s) => (new Date(s.date_end) > new Date(max) ? s.date_end : max),
    first.date_end
  );

  const raceWeekend = await prisma.raceWeekend.upsert({
    where: { meetingKey: first.meeting_key },
    create: {
      meetingKey: first.meeting_key,
      year,
      round: round ?? 0,
      circuitName: first.circuit_short_name,
      country: first.country_name,
      location: first.location,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
    },
    update: {
      circuitName: first.circuit_short_name,
      country: first.country_name,
      location: first.location,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      ...(round !== null ? { round } : {}),
    },
  });

  for (const s of sessions) {
    const type = mapSessionType(s.session_name);
    if (!type) continue;

    await prisma.session.upsert({
      where: { openf1SessionKey: s.session_key },
      create: {
        raceWeekendId: raceWeekend.id,
        type,
        openf1SessionKey: s.session_key,
        startTime: new Date(s.date_start),
        endTime: new Date(s.date_end),
        status: deriveStatus(s.date_start, s.date_end),
      },
      update: {
        startTime: new Date(s.date_start),
        endTime: new Date(s.date_end),
        status: deriveStatus(s.date_start, s.date_end),
      },
    });
  }

  return raceWeekend;
}

export function deriveStatus(dateStart: string, dateEnd: string): "SCHEDULED" | "LIVE" | "COMPLETED" {
  const now = Date.now();
  const start = new Date(dateStart).getTime();
  const end = new Date(dateEnd).getTime();
  if (now < start) return "SCHEDULED";
  if (now > end) return "COMPLETED";
  return "LIVE";
}

/** Fetch a full OpenF1 session list for a meeting and upsert the weekend + sessions. */
export async function ingestMeeting(meetingKey: number | "latest") {
  const sessions = await openf1.getSessions({ meeting_key: meetingKey });
  return upsertWeekendFromOpenF1Sessions(sessions);
}
