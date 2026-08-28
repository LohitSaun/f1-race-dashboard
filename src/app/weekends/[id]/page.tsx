"use client";

import { use } from "react";
import Link from "next/link";
import { useWeekend, useTrackEvolution } from "@/lib/queries";
import { StatusBadge } from "@/components/LiveBadge";
import { TrackEvolutionChart } from "@/components/TrackEvolutionChart";
import { SESSION_TYPE_LABEL } from "@/lib/format";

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

      <h1 className="mt-2 text-2xl font-bold tracking-tight">{weekend.circuitName}</h1>
      <p className="mt-1 text-sm text-neutral-400">
        {weekend.country} · {weekend.year} Round {weekend.round}
      </p>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Sessions
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {weekend.sessions.map((session) => (
            <Link
              key={session.id}
              href={`/sessions/${session.id}`}
              className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 p-4 transition-colors hover:border-neutral-700 hover:bg-neutral-900"
            >
              <span className="font-medium">
                {SESSION_TYPE_LABEL[session.type] ?? session.type}
              </span>
              <StatusBadge status={session.status} />
            </Link>
          ))}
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
