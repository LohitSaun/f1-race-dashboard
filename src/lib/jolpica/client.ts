import { JolpicaRace, JolpicaRaceTableResponse } from "./types";

const BASE_URL = "https://api.jolpi.ca/ergast/f1";

export const jolpica = {
  /** Full race calendar (with session dates) for a season. */
  async getSeasonCalendar(year: number): Promise<JolpicaRace[]> {
    const res = await fetch(`${BASE_URL}/${year}.json`, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Jolpica calendar request failed: ${res.status} ${res.statusText}`);
    }
    const json = await res.json();
    return JolpicaRaceTableResponse.parse(json).MRData.RaceTable.Races;
  },
};
