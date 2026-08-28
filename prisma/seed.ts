import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { openf1 } from "../src/lib/openf1/client";
import { upsertWeekendFromOpenF1Sessions } from "../src/lib/ingest/upsertWeekend";
import { finalizeSession } from "../src/lib/ingest/poll";

// 2024 Monaco Grand Prix — a fully completed weekend, good general-purpose fixture
// for dev/testing (tight track => interesting tyre deg + track evolution story).
const SEED_MEETING_KEY = 1236;

async function main() {
  console.log(`Seeding from OpenF1 meeting_key=${SEED_MEETING_KEY} (2024 Monaco GP)...`);

  const sessions = await openf1.getSessions({ meeting_key: SEED_MEETING_KEY });
  if (sessions.length === 0) {
    throw new Error(`No sessions found for meeting_key=${SEED_MEETING_KEY}`);
  }

  await upsertWeekendFromOpenF1Sessions(sessions);

  for (const s of sessions) {
    const dbSession = await prisma.session.findUnique({
      where: { openf1SessionKey: s.session_key },
    });
    if (!dbSession) {
      console.warn(`  skip: no DB session row for ${s.session_name} (unrecognized session type?)`);
      continue;
    }

    console.log(`  ingesting ${s.session_name} (session_key=${s.session_key})...`);
    // Telemetry backfill is throttled to stay under OpenF1's 30 req/min cap (~2s/request),
    // so capping this at 3 laps/driver instead of finalizeSession's live-ingestion default
    // of 8 keeps a fresh dev seed to a reasonable ~10-15 min instead of ~30+.
    await finalizeSession(dbSession.id, s.session_key, { maxLapsPerDriver: 3 });
    await prisma.session.update({
      where: { id: dbSession.id },
      data: { status: "COMPLETED", lastPolledAt: new Date() },
    });
  }

  const [weekendCount, sessionCount, driverCount, lapCount, stintCount, telemetryCount] =
    await Promise.all([
      prisma.raceWeekend.count(),
      prisma.session.count(),
      prisma.driver.count(),
      prisma.lap.count(),
      prisma.tyreStint.count(),
      prisma.telemetry.count(),
    ]);

  console.log("\nSeed complete:");
  console.table({
    raceWeekends: weekendCount,
    sessions: sessionCount,
    drivers: driverCount,
    laps: lapCount,
    stints: stintCount,
    telemetryRows: telemetryCount,
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
