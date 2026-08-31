"use client";

import Link from "next/link";
import { useWeekends, useLiveStatus } from "@/lib/queries";
import { RefreshButton } from "@/components/RefreshButton";
import { StatusBadge } from "@/components/LiveBadge";
import { SESSION_TYPE_LABEL } from "@/lib/format";
import { LandmarkPhoto } from "@/components/LandmarkPhoto";

export default function HomePage() {
  const { data: weekends, isLoading } = useWeekends();
  const { data: live } = useLiveStatus();

  const weekendsByYear = new Map<number, NonNullable<typeof weekends>>();
  for (const w of weekends ?? []) {
    const arr = weekendsByYear.get(w.year) ?? [];
    arr.push(w);
    weekendsByYear.set(w.year, arr);
  }
  const years = [...weekendsByYear.keys()].sort((a, b) => b - a);

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">F1 Race Dashboard</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Live timing, telemetry, and an AI race engineer for every session.
          </p>
        </div>
        <RefreshButton />
      </div>

      {live?.liveSession && (
        <Link
          href={`/sessions/${live.liveSession.id}`}
          className="mt-6 flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 px-5 py-4 transition-colors hover:bg-red-500/15"
        >
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge status="LIVE" />
              <span className="font-semibold">
                {SESSION_TYPE_LABEL[live.liveSession.type] ?? live.liveSession.type}
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-400">
              {live.liveSession.raceWeekend.circuitName}, {live.liveSession.raceWeekend.country} —{" "}
              {live.liveSession.raceWeekend.year} Round {live.liveSession.raceWeekend.round}
            </p>
          </div>
          <span className="text-sm text-red-400">Watch live →</span>
        </Link>
      )}

      <div className="mt-10 space-y-10">
        {isLoading && <p className="text-sm text-neutral-500">Loading weekends…</p>}

        {!isLoading && years.length === 0 && (
          <p className="text-sm text-neutral-500">
            No race weekends yet. Seed the database or hit &ldquo;Refresh now&rdquo; to pull the
            latest meeting from OpenF1.
          </p>
        )}

        {years.map((year) => (
          <section key={year}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {year}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {weekendsByYear.get(year)!.map((weekend, index) => {
                const isLive = weekend.sessions.some((s) => s.status === "LIVE");
                const isAboveTheFold = year === years[0] && index < 2;
                return (
                  <Link
                    key={weekend.id}
                    href={`/weekends/${weekend.id}`}
                    className="group overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 transition-colors hover:border-neutral-700"
                  >
                    <div className="relative h-32 w-full overflow-hidden bg-neutral-800">
                      <LandmarkPhoto
                        circuitName={weekend.circuitName}
                        className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                        priority={isAboveTheFold}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3">
                        <div>
                          <p className="font-semibold text-white drop-shadow-sm">
                            {weekend.circuitName}
                          </p>
                          <p className="text-xs text-neutral-300">
                            {weekend.country} · Round {weekend.round}
                          </p>
                        </div>
                        {isLive && <StatusBadge status="LIVE" />}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 p-3">
                      {weekend.sessions.map((s) => (
                        <span
                          key={s.id}
                          className="rounded bg-neutral-800 px-1.5 py-0.5 text-[11px] text-neutral-400"
                        >
                          {s.type.replace("_", " ")}
                        </span>
                      ))}
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
