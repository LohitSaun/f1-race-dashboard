import { prisma } from "@/lib/prisma";
import { openf1 } from "@/lib/openf1/client";
import { generateSessionSummary } from "@/lib/ai/generateSummary";
import { upsertWeekendFromOpenF1Sessions, deriveStatus } from "./upsertWeekend";
import {
  upsertDriversForSession,
  upsertLapsForSession,
  upsertStintsForSession,
  upsertTelemetryForMissingLaps,
} from "./upsertSessionData";

export type PollResult = {
  sessionsChecked: number;
  sessionsIngested: { openf1SessionKey: number; status: string; lapsUpserted: number }[];
  completedSessionIds: string[];
};

/**
 * Detects the current/upcoming meeting via OpenF1, upserts the weekend + its sessions, then:
 *  - for a LIVE session, does a capped incremental pull (laps/stints/recent telemetry)
 *  - for a session that just transitioned to COMPLETED, does one finalize pull
 *  - for a session already marked COMPLETED in our DB, does nothing — it's already ingested.
 * That last case matters: an external cron hits this every 30-60s indefinitely, and the
 * "latest" meeting includes every session in the weekend, not just the live one — without
 * skipping already-completed sessions, every tick would re-pull the entire weekend's data.
 */
export async function pollLatestMeeting(): Promise<PollResult> {
  const latestSessions = await openf1.getSessions({ meeting_key: "latest" });
  const result: PollResult = { sessionsChecked: 0, sessionsIngested: [], completedSessionIds: [] };

  if (latestSessions.length === 0) return result;

  await upsertWeekendFromOpenF1Sessions(latestSessions);

  for (const s of latestSessions) {
    result.sessionsChecked++;
    const status = deriveStatus(s.date_start, s.date_end);
    if (status === "SCHEDULED") continue;

    const dbSession = await prisma.session.findUnique({
      where: { openf1SessionKey: s.session_key },
    });
    if (!dbSession) continue;
    if (dbSession.status === "COMPLETED") continue; // already fully ingested

    let lapsUpserted = 0;
    if (status === "LIVE") {
      ({ lapsUpserted } = await ingestSession(dbSession.id, s.session_key));
    } else if (status === "COMPLETED") {
      await finalizeSession(dbSession.id, s.session_key);
      result.completedSessionIds.push(dbSession.id);
    }

    await prisma.session.update({
      where: { id: dbSession.id },
      data: { status, lastPolledAt: new Date() },
    });

    result.sessionsIngested.push({ openf1SessionKey: s.session_key, status, lapsUpserted });
  }

  // Best-effort: a missing/invalid OPENROUTER_API_KEY or a transient AI failure shouldn't
  // fail the ingestion poll itself — the summary can always be regenerated later.
  for (const sessionId of result.completedSessionIds) {
    try {
      await generateSessionSummary(sessionId);
    } catch (err) {
      console.error(`[ingest/poll] AI summary generation failed for session ${sessionId}`, err);
    }
  }

  return result;
}

/** Full data pull for one session: drivers, laps, stints, and incremental telemetry. */
export async function ingestSession(sessionId: string, openf1SessionKey: number) {
  const driverIdByNumber = await upsertDriversForSession(sessionId, openf1SessionKey);
  const { lapsUpserted, stints } = await upsertLapsForSession(
    sessionId,
    openf1SessionKey,
    driverIdByNumber
  );
  await upsertStintsForSession(sessionId, stints, driverIdByNumber);
  await upsertTelemetryForMissingLaps(sessionId, openf1SessionKey, driverIdByNumber);

  return { lapsUpserted };
}

/**
 * Full pull used right after a session transitions to COMPLETED. `maxLapsPerDriver` bounds how
 * many laps per driver get telemetry backfilled in this pass — car_data is one OpenF1 request
 * per lap, so an uncapped pull across ~20 drivers and 20-78 laps is thousands of requests.
 * Default here favors having *some* telemetry for every driver over exhaustive coverage.
 */
export async function finalizeSession(
  sessionId: string,
  openf1SessionKey: number,
  options: { maxLapsPerDriver?: number } = {}
) {
  const driverIdByNumber = await upsertDriversForSession(sessionId, openf1SessionKey);
  const { stints } = await upsertLapsForSession(sessionId, openf1SessionKey, driverIdByNumber);
  await upsertStintsForSession(sessionId, stints, driverIdByNumber);
  await upsertTelemetryForMissingLaps(sessionId, openf1SessionKey, driverIdByNumber, {
    maxLapsPerDriver: options.maxLapsPerDriver ?? 8,
  });
}
