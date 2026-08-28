import { prisma } from "@/lib/prisma";
import { openf1 } from "@/lib/openf1/client";
import { mapCompound, integrateDistance } from "@/lib/openf1/mappers";
import type { OpenF1Stint } from "@/lib/openf1/types";

/** Upserts every driver present in the session and links them to it. */
export async function upsertDriversForSession(sessionId: string, openf1SessionKey: number) {
  const drivers = await openf1.getDrivers({ session_key: openf1SessionKey });

  const driverIdByNumber = new Map<number, string>();

  for (const d of drivers) {
    const driver = await prisma.driver.upsert({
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
    });
    driverIdByNumber.set(d.driver_number, driver.id);
  }

  return driverIdByNumber;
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

  let upserted = 0;
  for (const lap of laps) {
    const driverId = driverIdByNumber.get(lap.driver_number);
    if (!driverId || lap.lap_number == null) continue;

    const driverStints = stintsByDriver.get(lap.driver_number) ?? [];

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
        compound: findCompoundForLap(driverStints, lap.lap_number),
      },
      update: {
        lapTime: lap.lap_duration ?? undefined,
        sector1Time: lap.duration_sector_1 ?? undefined,
        sector2Time: lap.duration_sector_2 ?? undefined,
        sector3Time: lap.duration_sector_3 ?? undefined,
        isPitLap: lap.is_pit_out_lap ?? false,
        compound: findCompoundForLap(driverStints, lap.lap_number),
      },
    });
    upserted++;
  }

  return { lapsUpserted: upserted, stints };
}

/** Upserts tyre stints for every driver in the session. */
export async function upsertStintsForSession(
  sessionId: string,
  stints: OpenF1Stint[],
  driverIdByNumber: Map<number, string>
) {
  let upserted = 0;
  for (const s of stints) {
    const driverId = driverIdByNumber.get(s.driver_number);
    if (!driverId) continue;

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
    upserted++;
  }
  return upserted;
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
      const dateStart = lapStartByDriverAndNumber.get(`${driverNumber}:${lap.lapNumber}`);
      if (!dateStart || lap.lapTime == null) continue;

      const dateEnd = new Date(new Date(dateStart).getTime() + lap.lapTime * 1000).toISOString();

      // Self-throttle to stay under OpenF1's 30 req/min cap (2s/request) even when other
      // requests (laps/stints polling, another session's backfill) share the same budget.
      // Applies before every attempt, not just successes — an empty result still spent a slot.
      await new Promise((resolve) => setTimeout(resolve, 2100));

      const t0 = Date.now();
      const carData = await openf1.getCarData({
        session_key: openf1SessionKey,
        driver_number: driverNumber,
        date_gte: dateStart,
        date_lte: dateEnd,
      });
      console.log(
        `    telemetry: driver ${driverNumber} lap ${lap.lapNumber} -> ${carData.length} samples (${Date.now() - t0}ms)`
      );
      if (carData.length === 0) continue;

      const points = integrateDistance(carData).map((p, i) => ({
        ...p,
        throttle: carData[i]?.throttle ?? null,
        brake: carData[i]?.brake ?? null,
        rpm: carData[i]?.rpm ?? null,
        drs: carData[i]?.drs ?? null,
        gear: carData[i]?.n_gear ?? null,
      }));

      await prisma.telemetry.upsert({
        where: {
          sessionId_driverId_lapNumber: {
            sessionId,
            driverId,
            lapNumber: lap.lapNumber,
          },
        },
        create: { sessionId, driverId, lapNumber: lap.lapNumber, points },
        update: { points },
      });
      upserted++;
    }
  }

  return upserted;
}
