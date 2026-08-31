import { JolpicaRace, JolpicaRaceTableResponse } from "./types";

const BASE_URL = "https://api.jolpi.ca/ergast/f1";

// A season's calendar never changes once published, so cache it in-process — a full
// history backfill would otherwise re-fetch the same handful of season calendars once per
// race weekend (e.g. 24 identical requests for "2024" instead of 1).
const calendarCache = new Map<number, Promise<JolpicaRace[]>>();

export const jolpica = {
  /** Full race calendar (with session dates) for a season. */
  getSeasonCalendar(year: number): Promise<JolpicaRace[]> {
    const cached = calendarCache.get(year);
    if (cached) return cached;

    const promise = (async () => {
      const res = await fetch(`${BASE_URL}/${year}.json`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Jolpica calendar request failed: ${res.status} ${res.statusText}`);
      }
      const json = await res.json();
      return JolpicaRaceTableResponse.parse(json).MRData.RaceTable.Races;
    })();

    calendarCache.set(year, promise);
    // Don't cache a rejected fetch — let the next call retry instead of permanently failing.
    promise.catch(() => calendarCache.delete(year));
    return promise;
  },
};
