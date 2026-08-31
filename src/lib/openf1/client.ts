import { z } from "zod";
import {
  OpenF1Session,
  OpenF1Meeting,
  OpenF1Driver,
  OpenF1Lap,
  OpenF1Stint,
  OpenF1CarData,
  OpenF1Position,
  OpenF1Weather,
  OpenF1Interval,
} from "./types";

const BASE_URL = "https://api.openf1.org/v1";

async function getJson<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  schema: z.ZodType<T>
): Promise<T[]> {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      // OpenF1's range-filter params (e.g. "date>=") already embed the "=" as part of the
      // operator — the value follows directly, with no separate "key=value" delimiter. Adding
      // one (as the normal case does) produces "date%3E%3D=..." which OpenF1 doesn't
      // recognize and silently 404s instead of filtering.
      const separator = k.endsWith(">=") || k.endsWith("<=") ? "" : "=";
      return `${encodeURIComponent(k)}${separator}${encodeURIComponent(String(v))}`;
    })
    .join("&");

  const url = `${BASE_URL}/${path}${query ? `?${query}` : ""}`;

  const maxRetries = 5;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { cache: "no-store" });
    } catch (err) {
      // Network-level failure (ECONNRESET, DNS hiccup, etc.) — fetch throws before we ever
      // get a status code, so this needs its own retry path alongside the 429 handling below.
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
        continue;
      }
      throw err;
    }

    if (res.status === 404) {
      // OpenF1 returns 404 (instead of an empty array) when a filtered query has no matches.
      return [];
    }
    if (res.status === 429 && attempt < maxRetries) {
      const retryAfterHeader = Number(res.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
        ? retryAfterHeader * 1000
        : 1000 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }
    if (!res.ok) {
      throw new Error(`OpenF1 ${path} request failed: ${res.status} ${res.statusText}`);
    }

    const json = await res.json();
    return z.array(schema).parse(json);
  }

  throw new Error(`OpenF1 ${path} request failed: rate limited after ${maxRetries} retries`);
}

export const openf1 = {
  /** Get sessions. Pass meetingKey="latest" to find the current/upcoming meeting. */
  getSessions(params: { meeting_key?: number | "latest"; session_key?: number; year?: number }) {
    return getJson("sessions", params, OpenF1Session);
  },

  /** Every meeting (race weekend) in a season, including pre-season testing — filter that out by name. */
  getMeetings(params: { year: number }) {
    return getJson("meetings", params, OpenF1Meeting);
  },

  getDrivers(params: { session_key: number | "latest" }) {
    return getJson("drivers", params, OpenF1Driver);
  },

  getLaps(params: { session_key: number; driver_number?: number; lap_number?: number }) {
    return getJson("laps", params, OpenF1Lap);
  },

  getStints(params: { session_key: number; driver_number?: number }) {
    return getJson("stints", params, OpenF1Stint);
  },

  getCarData(params: {
    session_key: number;
    driver_number: number;
    date_gte?: string;
    date_lte?: string;
  }) {
    const { date_gte, date_lte, ...rest } = params;
    return getJson(
      "car_data",
      {
        ...rest,
        ...(date_gte ? { "date>=": date_gte } : {}),
        ...(date_lte ? { "date<=": date_lte } : {}),
      },
      OpenF1CarData
    );
  },

  getPosition(params: { session_key: number; driver_number?: number }) {
    return getJson("position", params, OpenF1Position);
  },

  getWeather(params: { session_key: number }) {
    return getJson("weather", params, OpenF1Weather);
  },

  getIntervals(params: { session_key: number; driver_number?: number }) {
    return getJson("intervals", params, OpenF1Interval);
  },
};
