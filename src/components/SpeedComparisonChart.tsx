"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTelemetry } from "@/lib/queries";
import { DriverTag } from "@/components/DriverTag";
import type { DriverSummary } from "@/types/api";

const PALETTE = ["#22d3ee", "#f97316", "#a3e635", "#e879f9", "#facc15", "#60a5fa"];

export function SpeedComparisonChart({
  sessionId,
  drivers,
  maxLap,
}: {
  sessionId: string;
  drivers: DriverSummary[];
  maxLap: number;
}) {
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>(
    drivers.slice(0, 2).map((d) => d.id)
  );
  const [lap, setLap] = useState(1);

  const { data: traces, isFetching } = useTelemetry(sessionId, selectedDriverIds, lap);

  const chartData = useMemo(() => {
    if (!traces || traces.length === 0) return [];

    // Merge each driver's (distance, speed) samples onto a shared set of distance buckets
    // so Recharts can plot them on one X axis.
    const bucketSize = 10; // meters
    const rowsByBucket = new Map<number, Record<string, number>>();

    for (const trace of traces) {
      const key = trace.driver.id;
      for (const point of trace.points) {
        const bucket = Math.round(point.distance / bucketSize) * bucketSize;
        const row = rowsByBucket.get(bucket) ?? { distance: bucket };
        row[key] = point.speed;
        rowsByBucket.set(bucket, row);
      }
    }

    return [...rowsByBucket.values()].sort((a, b) => a.distance - b.distance);
  }, [traces]);

  function toggleDriver(id: string) {
    setSelectedDriverIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-neutral-400">
          Lap
          <input
            type="number"
            min={1}
            max={maxLap}
            value={lap}
            onChange={(e) => setLap(Math.max(1, Number(e.target.value) || 1))}
            className="w-16 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          {drivers.map((driver) => {
            const selected = selectedDriverIds.includes(driver.id);
            return (
              <button
                key={driver.id}
                onClick={() => toggleDriver(driver.id)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  selected
                    ? "border-neutral-500 bg-neutral-800"
                    : "border-neutral-800 bg-transparent text-neutral-500 hover:border-neutral-700"
                }`}
              >
                <DriverTag driver={driver} dense />
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 h-96 w-full">
        {selectedDriverIds.length === 0 ? (
          <p className="text-sm text-neutral-500">Select at least one driver.</p>
        ) : isFetching ? (
          <p className="text-sm text-neutral-500">Loading telemetry…</p>
        ) : chartData.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No telemetry stored for lap {lap} with the selected driver(s) yet.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
              <XAxis
                dataKey="distance"
                stroke="#737373"
                fontSize={12}
                tickLine={false}
                unit="m"
                type="number"
                domain={["dataMin", "dataMax"]}
              />
              <YAxis stroke="#737373" fontSize={12} tickLine={false} unit=" km/h" width={70} />
              <Tooltip
                contentStyle={{
                  background: "#171717",
                  border: "1px solid #404040",
                  borderRadius: 8,
                  fontSize: 13,
                }}
                labelFormatter={(v) => `${v}m`}
              />
              <Legend
                formatter={(value) => drivers.find((d) => d.id === value)?.fullName ?? value}
              />
              {/* Palette by index rather than team color — teammates share a team color,
                  which would make their traces indistinguishable when both are selected. */}
              {(traces ?? []).map((trace, i) => (
                <Line
                  key={trace.driver.id}
                  type="monotone"
                  dataKey={trace.driver.id}
                  name={trace.driver.id}
                  stroke={PALETTE[i % PALETTE.length]}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
