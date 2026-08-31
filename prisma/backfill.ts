import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { openf1 } from "../src/lib/openf1/client";
import { upsertWeekendFromOpenF1Sessions, deriveStatus } from "../src/lib/ingest/upsertWeekend";
import {
  upsertDriversForSession,
  upsertLapsForSession,
  upsertStintsForSession,
} from "../src/lib/ingest/upsertSessionData";

// Adjust this range to backfill a different window. Note: telemetry is intentionally NOT
// backfilled here (see the telemetry API route) — bulk-fetching car_data for every driver
// across this many sessions would be tens of thousands of requests. Weekends/sessions/
// laps/stints only, which is enough to browse the calendar, lap tables, and tyre strategy;
// speed-comparison telemetry fetches itself on first view of a given lap.
const YEARS = [2024, 2025, 2026];

// Self-throttle: each session below fires ~3 OpenF1 requests (drivers, laps, stints — the
// latter two run concurrently). At this delay between sessions that's comfortably under
// OpenF1's 30 req/min cap even accounting for the concurrent pair.
const DELAY_BETWEEN_SESSIONS_MS = 6500;

async function main() {
  let weekendsProcessed = 0;
  let sessionsIngested = 0;
  let sessionsSkipped = 0;

  for (const year of YEARS) {
    console.log(`\n=== ${year} ===`);
    const meetings = (await openf1.getMeetings({ year })).filter(
      (m) => !m.meeting_name.toLowerCase().includes("testing")
    );
    console.log(`${meetings.length} race weekends found`);

    for (const meeting of meetings) {
      const sessions = await openf1.getSessions({ meeting_key: meeting.meeting_key });
      if (sessions.length === 0) continue;

      await upsertWeekendFromOpenF1Sessions(sessions);
      weekendsProcessed++;
      console.log(`  ${meeting.meeting_name} (${meeting.circuit_short_name})`);

      for (const s of sessions) {
        const dbSession = await prisma.session.findUnique({
          where: { openf1SessionKey: s.session_key },
        });
        if (!dbSession) continue; // unrecognized session type — upsertWeekend already skipped it

        // NOT dbSession.status — upsertWeekendFromOpenF1Sessions sets status to COMPLETED for
        // any past session the moment its row is created (derived purely from date vs. now),
        // before this loop has pulled a single lap. Checking status here would skip every
        // brand-new historical session on the very run meant to ingest it. Check real data
        // instead — a lap row existing is the actual signal that this session was processed.
        const lapCount = await prisma.lap.count({ where: { sessionId: dbSession.id } });
        if (lapCount > 0) {
          sessionsSkipped++;
          continue; // already ingested in a prior run — backfill is resumable
        }

        const status = deriveStatus(s.date_start, s.date_end);
        if (status === "SCHEDULED") continue; // future session, nothing to pull yet

        await new Promise((resolve) => setTimeout(resolve, DELAY_BETWEEN_SESSIONS_MS));

        const driverIdByNumber = await upsertDriversForSession(dbSession.id, s.session_key);
        const { stints } = await upsertLapsForSession(dbSession.id, s.session_key, driverIdByNumber);
        await upsertStintsForSession(dbSession.id, stints, driverIdByNumber);

        await prisma.session.update({
          where: { id: dbSession.id },
          data: { status, lastPolledAt: new Date() },
        });

        sessionsIngested++;
        console.log(`    ${s.session_name}: ingested`);
      }
    }
  }

  console.log("\nBackfill complete:");
  console.table({ weekendsProcessed, sessionsIngested, sessionsSkipped });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
