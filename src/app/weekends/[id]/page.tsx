"use client";

import { use } from "react";
import Link from "next/link";
import { useWeekend, useTrackEvolution } from "@/lib/queries";
import { StatusBadge } from "@/components/LiveBadge";
import { TrackEvolutionChart } from "@/components/TrackEvolutionChart";
import { SESSION_TYPE_LABEL, formatLapTime } from "@/lib/format";
import { LandmarkPhoto } from "@/components/LandmarkPhoto";
import type { SessionType } from "@/types/api";

function SessionTypeIcon({ type, className }: { type: SessionType; className?: string }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
  };
  if (type === "RACE") {
    return (
      <svg {...common}>
        <path d="M5 3v18" />
        <path d="M5 4h4l1 2h4l1-2h4v9h-4l-1-2h-4l-1 2H5" />
      </svg>
    );
  }
  if (type === "SPRINT") {
    return (
      <svg {...common}>
        <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
      </svg>
    );
  }
  if (type === "QUALIFYING" || type === "SPRINT_QUALIFYING") {
    return (
      <svg {...common}>
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l3 2" />
        <path d="M9 2h6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 1 5.4-5.4L21 6l-3-3-3.3 3.3Z" />
    </svg>
  );
}

export default function WeekendPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: weekend, isLoading } = useWeekend(id);
  const { data: trackEvolution } = useTrackEvolution(id);

  if (isLoading) {
    return <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 text-neutral-500">Loading…</main>;
  }
  if (!weekend) {
    return <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 text-neutral-500">Weekend not found.</main>;
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
      <Link href="/" className="text-sm text-neutral-500 hover:text-neutral-300">
        ← All weekends
      </Link>

      <div className="relative mt-2 h-56 w-full overflow-hidden rounded-lg bg-neutral-800">
        <LandmarkPhoto circuitName={weekend.circuitName} className="h-full w-full" priority />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5">
          <h1 className="text-3xl font-bold tracking-tight text-white drop-shadow-sm">
            {weekend.circuitName}
          </h1>
          <p className="mt-1 text-sm text-neutral-200">
            {weekend.country} · {weekend.year} Round {weekend.round}
          </p>
        </div>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Sessions
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {weekend.sessions.map((session) => {
            const best = trackEvolution?.find((p) => p.sessionId === session.id);
            return (
              <Link
                key={session.id}
                href={`/sessions/${session.id}`}
                className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4 transition-colors hover:border-neutral-700 hover:bg-neutral-900"
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-medium">
                    <SessionTypeIcon type={session.type} className="h-4 w-4 text-cyan-400" />
                    {SESSION_TYPE_LABEL[session.type] ?? session.type}
                  </span>
                  <StatusBadge status={session.status} />
                </div>
                <div className="mt-3 border-t border-neutral-800 pt-3">
                  {best?.bestLapTime != null ? (
                    <>
                      <p className="font-mono text-lg text-neutral-100">
                        {formatLapTime(best.bestLapTime)}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-neutral-500">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: best.driver?.teamColor
                              ? `#${best.driver.teamColor}`
                              : "#6b7280",
                          }}
                        />
                        {best.driver?.fullName ?? "Unknown driver"} · fastest lap
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-neutral-600">No lap data yet</p>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Track evolution — best lap per session
        </h2>
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
          {trackEvolution ? (
            <TrackEvolutionChart points={trackEvolution} />
          ) : (
            <p className="text-sm text-neutral-500">Loading…</p>
          )}
        </div>
      </section>
    </main>
  );
}
