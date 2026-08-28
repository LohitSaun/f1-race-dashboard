"use client";

import { useState } from "react";
import { useLaps } from "@/lib/queries";
import { DriverTag } from "@/components/DriverTag";
import { COMPOUND_COLOR, formatGap, formatLapTime, formatSectorTime } from "@/lib/format";
import type { DriverSummary } from "@/types/api";

export function LapTable({
  sessionId,
  drivers,
  maxLap,
}: {
  sessionId: string;
  drivers: DriverSummary[];
  maxLap: number;
}) {
  const [driverId, setDriverId] = useState<string>("");
  const [lapMin, setLapMin] = useState<number | undefined>(undefined);
  const [lapMax, setLapMax] = useState<number | undefined>(undefined);

  const { data: laps, isLoading } = useLaps(sessionId, {
    driverId: driverId || undefined,
    lapMin,
    lapMax,
  });

  return (
    <div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm text-neutral-400">
          Driver
          <select
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
            className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100"
          >
            <option value="">All drivers</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-neutral-400">
          From lap
          <input
            type="number"
            min={1}
            max={maxLap}
            value={lapMin ?? ""}
            onChange={(e) => setLapMin(e.target.value ? Number(e.target.value) : undefined)}
            className="w-20 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-neutral-400">
          To lap
          <input
            type="number"
            min={1}
            max={maxLap}
            value={lapMax ?? ""}
            onChange={(e) => setLapMax(e.target.value ? Number(e.target.value) : undefined)}
            className="w-20 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100"
          />
        </label>
      </div>

      <div className="mt-4 max-h-[32rem] overflow-auto rounded-lg border border-neutral-800">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="sticky top-0 bg-neutral-900 text-neutral-500">
            <tr className="text-left">
              <th className="px-3 py-2 font-medium">Lap</th>
              <th className="px-3 py-2 font-medium">Driver</th>
              <th className="px-3 py-2 font-medium">Lap time</th>
              <th className="px-3 py-2 font-medium">S1</th>
              <th className="px-3 py-2 font-medium">S2</th>
              <th className="px-3 py-2 font-medium">S3</th>
              <th className="px-3 py-2 font-medium">Gap</th>
              <th className="px-3 py-2 font-medium">Tyre</th>
              <th className="px-3 py-2 font-medium">Pit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-900">
            {isLoading && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-neutral-500">
                  Loading…
                </td>
              </tr>
            )}
            {!isLoading && (laps?.length ?? 0) === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-neutral-500">
                  No laps match these filters.
                </td>
              </tr>
            )}
            {laps?.map((lap) => (
              <tr key={lap.id} className={lap.isPitLap ? "bg-amber-500/5" : undefined}>
                <td className="px-3 py-1.5 text-neutral-400">{lap.lapNumber}</td>
                <td className="px-3 py-1.5">
                  <DriverTag driver={lap.driver} dense />
                </td>
                <td
                  className={`px-3 py-1.5 font-mono ${lap.isPersonalBest ? "text-purple-400" : ""}`}
                >
                  {formatLapTime(lap.lapTime)}
                </td>
                <td className="px-3 py-1.5 font-mono text-neutral-400">
                  {formatSectorTime(lap.sector1Time)}
                </td>
                <td className="px-3 py-1.5 font-mono text-neutral-400">
                  {formatSectorTime(lap.sector2Time)}
                </td>
                <td className="px-3 py-1.5 font-mono text-neutral-400">
                  {formatSectorTime(lap.sector3Time)}
                </td>
                <td className="px-3 py-1.5 font-mono text-neutral-400">
                  {formatGap(lap.gapToLeader)}
                </td>
                <td className="px-3 py-1.5">
                  {lap.compound && (
                    <span
                      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium text-neutral-950"
                      style={{ backgroundColor: COMPOUND_COLOR[lap.compound] }}
                    >
                      {lap.compound[0]}
                    </span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-neutral-500">{lap.isPitLap ? "PIT" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
