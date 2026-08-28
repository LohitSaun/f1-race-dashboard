"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TrackEvolutionPoint } from "@/types/api";
import { SESSION_TYPE_LABEL, formatLapTime } from "@/lib/format";

export function TrackEvolutionChart({ points }: { points: TrackEvolutionPoint[] }) {
  const chartData = points
    .filter((p) => p.bestLapTime != null)
    .map((p) => ({
      session: SESSION_TYPE_LABEL[p.sessionType] ?? p.sessionType,
      bestLapTime: p.bestLapTime,
      driverName: p.driver?.fullName ?? null,
    }));

  if (chartData.length === 0) {
    return <p className="text-sm text-neutral-500">No completed sessions with lap data yet.</p>;
  }

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
          <XAxis dataKey="session" stroke="#737373" fontSize={12} tickLine={false} />
          <YAxis
            stroke="#737373"
            fontSize={12}
            tickLine={false}
            domain={["dataMin - 0.5", "dataMax + 0.5"]}
            tickFormatter={(v) => formatLapTime(v)}
            width={70}
          />
          <Tooltip
            contentStyle={{
              background: "#171717",
              border: "1px solid #404040",
              borderRadius: 8,
              fontSize: 13,
            }}
            formatter={(value, _name, item) => [
              formatLapTime(typeof value === "number" ? value : Number(value)),
              (item.payload as { driverName?: string }).driverName ?? "Best lap",
            ]}
          />
          <Line
            type="monotone"
            dataKey="bestLapTime"
            stroke="#22d3ee"
            strokeWidth={2}
            dot={{ r: 4, fill: "#22d3ee" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
