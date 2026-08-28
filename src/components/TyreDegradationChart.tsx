"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Scatter,
  ScatterChart,
  Tooltip,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { DriverTag } from "@/components/DriverTag";
import { COMPOUND_COLOR, formatDelta } from "@/lib/format";
import type { DriverSummary, Stint } from "@/types/api";

export function TyreDegradationChart({
  stints,
  drivers,
}: {
  stints: Stint[];
  drivers: DriverSummary[];
}) {
  const driversWithStints = drivers.filter((d) => stints.some((s) => s.driver.id === d.id));
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>([]);
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);

  // `stints` loads asynchronously (unlike `drivers`, already resolved via the session query
  // by the time this mounts), so it can still be empty on first render. Seed the default
  // selection once real data arrives, but only once — not on every stints refetch, so it
  // doesn't stomp on a selection the user already changed.
  useEffect(() => {
    if (!hasInitializedSelection && driversWithStints.length > 0) {
      setSelectedDriverIds(driversWithStints.slice(0, 3).map((d) => d.id));
      setHasInitializedSelection(true);
    }
  }, [driversWithStints, hasInitializedSelection]);

  function toggleDriver(id: string) {
    setSelectedDriverIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  }

  const series = useMemo(() => {
    return stints
      .filter((s) => selectedDriverIds.includes(s.driver.id) && s.points.length > 0)
      .map((stint) => ({
        key: stint.id,
        name: `${stint.driver.fullName} · S${stint.stintNumber} (${stint.compound})`,
        compound: stint.compound,
        data: stint.points
          .filter((p) => p.deltaFromStintBest != null)
          .map((p) => ({ tyreAge: p.tyreAge, delta: p.deltaFromStintBest, lapNumber: p.lapNumber })),
      }))
      .filter((s) => s.data.length > 0);
  }, [stints, selectedDriverIds]);

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {driversWithStints.map((driver) => {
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

      <div className="mt-4 h-96 w-full">
        {series.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No stint lap data for the selected driver(s) yet.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
              <XAxis
                dataKey="tyreAge"
                name="Tyre age"
                type="number"
                stroke="#737373"
                fontSize={12}
                tickLine={false}
                unit=" laps"
              />
              <YAxis
                dataKey="delta"
                name="Delta vs. stint best"
                type="number"
                stroke="#737373"
                fontSize={12}
                tickLine={false}
                tickFormatter={(v) => formatDelta(v)}
                width={60}
              />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                contentStyle={{
                  background: "#171717",
                  border: "1px solid #404040",
                  borderRadius: 8,
                  fontSize: 13,
                }}
                formatter={(value, name) => [
                  name === "delta" ? formatDelta(Number(value)) : value,
                  name === "delta" ? "Delta vs. stint best" : "Tyre age",
                ]}
              />
              <Legend />
              {series.map((s) => (
                <Scatter
                  key={s.key}
                  name={s.name}
                  data={s.data}
                  fill={COMPOUND_COLOR[s.compound] ?? "#6b7280"}
                  line={{ strokeWidth: 1.5 }}
                  lineType="joint"
                />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
