import { prisma } from "@/lib/prisma";
import { openf1 } from "@/lib/openf1/client";
import { mapCompound, integrateDistance } from "@/lib/openf1/mappers";
import type { OpenF1Stint } from "@/lib/openf1/types";

/**
 * Runs `fn` over `items` with bounded concurrency instead of one-at-a-time or fully unbounded.
 * `npx prisma dev`'s local dev Postgres (not real Postgres — a lightweight proxy) turned out
 * unable to survive ~20 simultaneous write connections during bulk backfill testing (it
 * crashed outright, `not_running`), even though its connection string advertises
 * `connection_limit=10`. A real Postgres (Neon/Supabase in production) wouldn't have this
 * problem, but batches of 5 is cheap insurance either way and still gets most of the win over
 * fully sequential (which was the actual bottleneck — see the call sites below).
 */
async function processInBatches<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    results.push(...(await Promise.all(batch.map(fn))));
  }
  return results;
}

/**
 * Upserts every driver present in the session and links them to it. Runs the upserts
 * concurrently (bounded by Prisma's connection pool, not one-at-a-time) — a session's driver
 * list is small (~20) so this matters less here than in the lap/stint loops below, but it's
 * the same fix for the same reason: serializing N independent DB round-trips is pure waste.
 */
export async function upsertDriversForSession(sessionId: string, openf1SessionKey: number) {
  const drivers = await openf1.getDrivers({ session_key: openf1SessionKey });

  const results = await processInBatches(drivers, 5, (d) =>
    prisma.driver
      .upsert({
        where: { driverNumber_teamName: { driverNumber: d.driver_number, teamName: d.team_name } },
        create: {
          driverNumber: d.driver_number,
          fullName: d.full_name,
          broadcastName: d.broadcast_name ?? undefined,
          teamName: d.team_name,
          teamColor: d.team_colour ?? undefined,
          headshotUrl: d.headshot_url ?? undefined,
          countryCode: d.country_code ?? undefined,
          sessions: { connect: { id: sessionId } },
        },
        update: {
          fullName: d.full_name,
          broadcastName: d.broadcast_name ?? undefined,
          teamColor: d.team_colour ?? undefined,
          headshotUrl: d.headshot_url ?? undefined,
          countryCode: d.country_code ?? undefined,
          sessions: { connect: { id: sessionId } },
        },
      })
      .then((driver) => [d.driver_number, driver.id] as const)
  );

  return new Map(results);
}

function findCompoundForLap(stints: OpenF1Stint[], lapNumber: number) {
  const stint = stints.find(
    (s) => lapNumber >= (s.lap_start ?? 1) && (s.lap_end == null || lapNumber <= s.lap_end)
  );
  return mapCompound(stint?.compound);
}

/** Upserts laps for every driver in the session, using stint data to backfill tyre compound. */
export async function upsertLapsForSession(
  sessionId: string,
  openf1SessionKey: number,
  driverIdByNumber: Map<number, string>
) {
  const [laps, stints] = await Promise.all([
    openf1.getLaps({ session_key: openf1SessionKey }),
    openf1.getStints({ session_key: openf1SessionKey }),
  ]);

  const stintsByDriver = new Map<number, OpenF1Stint[]>();
  for (const s of stints) {
    const arr = stintsByDriver.get(s.driver_number) ?? [];
    arr.push(s);
    stintsByDriver.set(s.driver_number, arr);
  }

  // A single session can have 500-1200+ laps across all drivers (a full race distance times
  // ~20 cars); upserting them one at a time, each a separate awaited round-trip, was the
  // actual bottleneck in bulk backfill (not the OpenF1 request throttle) — a race weekend was
  // taking minutes of pure serialized DB latency. Batched concurrency is the same fix as the
  // driver loop above.
  const results = await processInBatches(laps, 5, async (lap) => {
      const driverId = driverIdByNumber.get(lap.driver_number);
      if (!driverId || lap.lap_number == null) return false;

      const driverStints = stintsByDriver.get(lap.driver_number) ?? [];
      const compound = findCompoundForLap(driverStints, lap.lap_number);

      await prisma.lap.upsert({
        where: {
          sessionId_driverId_lapNumber: {
            sessionId,
            driverId,
            lapNumber: lap.lap_number,
          },
        },
        create: {
          sessionId,
          driverId,
          lapNumber: lap.lap_number,
          lapTime: lap.lap_duration ?? undefined,
          sector1Time: lap.duration_sector_1 ?? undefined,
          sector2Time: lap.duration_sector_2 ?? undefined,
          sector3Time: lap.duration_sector_3 ?? undefined,
          isPitLap: lap.is_pit_out_lap ?? false,
          compound,
        },
        update: {
          lapTime: lap.lap_duration ?? undefined,
          sector1Time: lap.duration_sector_1 ?? undefined,
          sector2Time: lap.duration_sector_2 ?? undefined,
          sector3Time: lap.duration_sector_3 ?? undefined,
          isPitLap: lap.is_pit_out_lap ?? false,
          compound,
        },
      });
      return true;
  });

  return { lapsUpserted: results.filter(Boolean).length, stints };
}

/** Upserts tyre stints for every driver in the session. */
export async function upsertStintsForSession(
  sessionId: string,
  stints: OpenF1Stint[],
  driverIdByNumber: Map<number, string>
) {
  const results = await processInBatches(stints, 5, async (s) => {
    const driverId = driverIdByNumber.get(s.driver_number);
    if (!driverId) return false;

    await prisma.tyreStint.upsert({
      where: {
        sessionId_driverId_stintNumber: {
          sessionId,
          driverId,
          stintNumber: s.stint_number,
        },
      },
      create: {
        sessionId,
        driverId,
        stintNumber: s.stint_number,
        compound: mapCompound(s.compound),
        // null means the driver never completed a lap on this stint (e.g. retired in a
        // first-lap incident) — treat it as starting at lap 1, same as findCompoundForLap.
        lapStart: s.lap_start ?? 1,
        lapEnd: s.lap_end ?? undefined,
        tyreAgeAtStart: s.tyre_age_at_start ?? 0,
      },
      update: {
        compound: mapCompound(s.compound),
        // null means the driver never completed a lap on this stint (e.g. retired in a
        // first-lap incident) — treat it as starting at lap 1, same as findCompoundForLap.
        lapStart: s.lap_start ?? 1,
        lapEnd: s.lap_end ?? undefined,
        tyreAgeAtStart: s.tyre_age_at_start ?? 0,
      },
    });
    return true;
  });
  return results.filter(Boolean).length;
}

/**
 * Fetches + caches telemetry for exactly one (driver, lap). Shared by the bulk backfill below
 * and the on-demand fetch in the telemetry API route (GET /api/sessions/[id]/telemetry falls
 * back to this when a requested lap isn't cached yet — see that route for why: bulk-backfilling
 * telemetry for every driver across years of history would be tens of thousands of requests).
 *
 * `dateStart` is optional — pass it when the caller already has it (the bulk path fetches all of
 * a session's laps in one request anyway) to skip a redundant lookup; the on-demand path doesn't
 * have it, so this fetches it itself.
 */
export async function fetchAndCacheTelemetryForLap(params: {
  sessionId: string;
  openf1SessionKey: number;
  driverNumber: number;
  driverId: string;
  lapNumber: number;
  lapTime: number;
  dateStart?: string;
}): Promise<boolean> {
  const { sessionId, openf1SessionKey, driverNumber, driverId, lapNumber, lapTime } = params;

  let dateStart = params.dateStart;
  if (!dateStart) {
    const [lap] = await openf1.getLaps({
      session_key: openf1SessionKey,
      driver_number: driverNumber,
      lap_number: lapNumber,
    });
    dateStart = lap?.date_start ?? undefined;
  }
  if (!dateStart) return false;

  const dateEnd = new Date(new Date(dateStart).getTime() + lapTime * 1000).toISOString();

  const carData = await openf1.getCarData({
    session_key: openf1SessionKey,
    driver_number: driverNumber,
    date_gte: dateStart,
    date_lte: dateEnd,
  });
  if (carData.length === 0) return false;

  const points = integrateDistance(carData).map((p, i) => ({
    ...p,
    throttle: carData[i]?.throttle ?? null,
    brake: carData[i]?.brake ?? null,
    rpm: carData[i]?.rpm ?? null,
    drs: carData[i]?.drs ?? null,
    gear: carData[i]?.n_gear ?? null,
  }));

  await prisma.telemetry.upsert({
    where: { sessionId_driverId_lapNumber: { sessionId, driverId, lapNumber } },
    create: { sessionId, driverId, lapNumber, points },
    update: { points },
  });
  return true;
}

/**
 * Backfills telemetry (speed/throttle/brake/etc. vs. distance) for laps that don't have it yet.
 * car_data is high-frequency, so this is capped per driver per poll to stay well within OpenF1's
 * rate limits during a live session; a full-session catch-up pass runs once the session completes.
 */
export async function upsertTelemetryForMissingLaps(
  sessionId: string,
  openf1SessionKey: number,
  driverIdByNumber: Map<number, string>,
  options: { maxLapsPerDriver?: number } = {}
) {
  const maxLapsPerDriver = options.maxLapsPerDriver ?? 3;
  let upserted = 0;

  // Fastest-first, not most-recent: a driver's last laps by lap number are disproportionately
  // cooldown/end-of-session laps that never closed properly (lapTime can read 500+s for what's
  // really an incomplete out-lap). Backfilling those wastes a request on a bogus multi-minute
  // car_data window that legitimately comes back empty. Fastest laps are reliably clean and are
  // also the most useful ones for the speed-comparison chart anyway.
  const laps = await prisma.lap.findMany({
    where: { sessionId, lapTime: { not: null }, isPitLap: false },
    orderBy: { lapTime: "asc" },
  });

  const existingTelemetry = await prisma.telemetry.findMany({
    where: { sessionId },
    select: { driverId: true, lapNumber: true },
  });
  const existingKeys = new Set(existingTelemetry.map((t) => `${t.driverId}:${t.lapNumber}`));

  const lapsByDriver = new Map<string, typeof laps>();
  for (const lap of laps) {
    const arr = lapsByDriver.get(lap.driverId) ?? [];
    arr.push(lap);
    lapsByDriver.set(lap.driverId, arr);
  }

  const openf1Laps = await openf1.getLaps({ session_key: openf1SessionKey });
  const lapStartByDriverAndNumber = new Map<string, string>();
  for (const l of openf1Laps) {
    if (l.date_start) lapStartByDriverAndNumber.set(`${l.driver_number}:${l.lap_number}`, l.date_start);
  }

  for (const [driverNumber, driverId] of driverIdByNumber.entries()) {
    const driverLaps = (lapsByDriver.get(driverId) ?? [])
      .filter((l) => !existingKeys.has(`${driverId}:${l.lapNumber}`))
      .slice(0, maxLapsPerDriver);

    for (const lap of driverLaps) {
      if (lap.lapTime == null) continue;

      // Self-throttle to stay under OpenF1's 30 req/min cap (2s/request) even when other
      // requests (laps/stints polling, another session's backfill) share the same budget.
      // Applies before every attempt, not just successes — an empty result still spent a slot.
      await new Promise((resolve) => setTimeout(resolve, 2100));

      const t0 = Date.now();
      const found = await fetchAndCacheTelemetryForLap({
        sessionId,
        openf1SessionKey,
        driverNumber,
        driverId,
        lapNumber: lap.lapNumber,
        lapTime: lap.lapTime,
        dateStart: lapStartByDriverAndNumber.get(`${driverNumber}:${lap.lapNumber}`),
      });
      console.log(
        `    telemetry: driver ${driverNumber} lap ${lap.lapNumber} -> ${found ? "cached" : "no data"} (${Date.now() - t0}ms)`
      );
      if (found) upserted++;
    }
  }

  return upserted;
}
