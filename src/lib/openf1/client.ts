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
  OpenF1Pit,
  OpenF1RaceControl,
} from "./types";
import { throttle } from "./throttle";
import { readCache, writeCache } from "./cache";

const BASE_URL = "https://api.openf1.org/v1";

interface ClientOptions {
  /**
   * Opt-in "safe for the free tier" mode used by the AI agent: check the Postgres cache first,
   * wait for a rate-limit slot before every network request, and cache what comes back.
   * Only valid for historical data (cache rows never expire). Ingestion leaves this off.
   */
  cached?: boolean;
}

async function getJson<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  schema: z.ZodType<T>,
  opts: ClientOptions = {}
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

  if (opts.cached) {
    const hit = await readCache(url);
    if (hit !== undefined) return z.array(schema).parse(hit);
  }

  const maxRetries = 5;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res: Response;
    try {
      if (opts.cached) await throttle(); // every attempt (incl. retries) counts toward the limit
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
      if (opts.cached) await writeCache(url, []);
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
    const parsed = z.array(schema).parse(json); // validate before caching, so bad data isn't stored
    if (opts.cached) await writeCache(url, json);
    return parsed;
  }

  throw new Error(`OpenF1 ${path} request failed: rate limited after ${maxRetries} retries`);
}

function createClient(opts: ClientOptions) {
  return {
    /** Get sessions. Pass meetingKey="latest" to find the current/upcoming meeting. */
    getSessions(params: { meeting_key?: number | "latest"; session_key?: number; year?: number }) {
      return getJson("sessions", params, OpenF1Session, opts);
    },

    /** Every meeting (race weekend) in a season, including pre-season testing — filter that out by name. */
    getMeetings(params: { year?: number; meeting_key?: number }) {
      return getJson("meetings", params, OpenF1Meeting, opts);
    },

    getDrivers(params: { session_key: number | "latest" }) {
      return getJson("drivers", params, OpenF1Driver, opts);
    },

    getLaps(params: { session_key: number; driver_number?: number; lap_number?: number }) {
      return getJson("laps", params, OpenF1Lap, opts);
    },

    getStints(params: { session_key: number; driver_number?: number }) {
      return getJson("stints", params, OpenF1Stint, opts);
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
        OpenF1CarData,
        opts
      );
    },

    getPosition(params: { session_key: number; driver_number?: number }) {
      return getJson("position", params, OpenF1Position, opts);
    },

    getWeather(params: { session_key: number }) {
      return getJson("weather", params, OpenF1Weather, opts);
    },

    getPit(params: { session_key: number; driver_number?: number }) {
      return getJson("pit", params, OpenF1Pit, opts);
    },

    getRaceControl(params: { session_key: number }) {
      return getJson("race_control", params, OpenF1RaceControl, opts);
    },

    getIntervals(params: { session_key: number; driver_number?: number }) {
      return getJson("intervals", params, OpenF1Interval, opts);
    },
  };
}

/** Plain client: no cache, no throttle. Used by ingestion/backfill/polling. */
export const openf1 = createClient({});

/** Cached + throttled client for the AI agent's tools (historical data only). */
export const openf1Agent = createClient({ cached: true });
