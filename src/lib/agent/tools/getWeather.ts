import { z } from "zod";
import { openf1Agent } from "@/lib/openf1/client";
import { defineTool, sessionKeyField } from "./types";
import { round } from "./helpers";

function stats(values: (number | null | undefined)[]) {
  const v = values.filter((x): x is number => x != null);
  if (v.length === 0) return null;
  return {
    min: round(Math.min(...v)),
    max: round(Math.max(...v)),
    avg: round(v.reduce((a, b) => a + b, 0) / v.length),
    start: round(v[0]),
    end: round(v[v.length - 1]),
  };
}

export const getWeather = defineTool({
  name: "getWeather",
  description:
    "Weather over the session, summarised: air and track temperature (min/max/average and how " +
    "they changed from start to end), humidity, max wind speed, and whether it rained (with the " +
    "time window). Use it for questions about grip, tyre wear or wet/dry conditions.",
  inputSchema: z.object({ sessionKey: sessionKeyField }),
  async execute({ sessionKey }) {
    const rows = (await openf1Agent.getWeather({ session_key: sessionKey })).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    if (rows.length === 0) throw new Error(`No weather data found for session ${sessionKey}`);

    const wet = rows.filter((r) => (r.rainfall ?? 0) > 0);
    return {
      samples: rows.length,
      fromUtc: rows[0].date,
      toUtc: rows[rows.length - 1].date,
      airTempC: stats(rows.map((r) => r.air_temperature)),
      trackTempC: stats(rows.map((r) => r.track_temperature)),
      humidityPct: stats(rows.map((r) => r.humidity)),
      maxWindSpeedMs: rows.some((r) => r.wind_speed != null)
        ? round(Math.max(...rows.map((r) => r.wind_speed ?? 0)))
        : null,
      rain:
        wet.length === 0
          ? { rained: false }
          : { rained: true, samplesWithRain: wet.length, firstUtc: wet[0].date, lastUtc: wet[wet.length - 1].date },
    };
  },
});
