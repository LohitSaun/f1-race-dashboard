"use client";

import { use } from "react";
import Link from "next/link";
import { useSession, useStints, useLaps } from "@/lib/queries";
import { StatusBadge } from "@/components/LiveBadge";
import { RefreshButton } from "@/components/RefreshButton";
import { SpeedComparisonChart } from "@/components/SpeedComparisonChart";
import { TyreDegradationChart } from "@/components/TyreDegradationChart";
import { LapTable } from "@/components/LapTable";
import { AISummaryPanel } from "@/components/AISummaryPanel";
import { RaceEngineerChat } from "@/components/RaceEngineerChat";
import { SESSION_TYPE_LABEL } from "@/lib/format";

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, isLoading } = useSession(id);
  const { data: stints } = useStints(id);
  const { data: laps } = useLaps(id);

  const maxLap = laps?.reduce((max, l) => Math.max(max, l.lapNumber), 0) ?? 0;

  if (isLoading) {
    return <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 text-neutral-500">Loading…</main>;
  }
  if (!session) {
    return <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 text-neutral-500">Session not found.</main>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
      <Link
        href={`/weekends/${session.raceWeekend.id}`}
        className="text-sm text-neutral-500 hover:text-neutral-300"
      >
        ← {session.raceWeekend.circuitName}
      </Link>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            {SESSION_TYPE_LABEL[session.type] ?? session.type}
          </h1>
          <StatusBadge status={session.status} />
        </div>
        <RefreshButton />
      </div>
      <p className="mt-1 text-sm text-neutral-400">
        {session.raceWeekend.circuitName}, {session.raceWeekend.country} — {session.raceWeekend.year}{" "}
        Round {session.raceWeekend.round}
      </p>

      <section className="mt-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          AI race engineer summary
        </h2>
        <AISummaryPanel sessionId={id} aiSummary={session.aiSummary} sessionStatus={session.status} />
      </section>

      {session.drivers.length === 0 ? (
        <p className="mt-10 text-sm text-neutral-500">
          No driver data ingested for this session yet.
        </p>
      ) : (
        <div className="mt-10 space-y-12">
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Speed comparison
            </h2>
            <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
              <SpeedComparisonChart sessionId={id} drivers={session.drivers} maxLap={maxLap || 1} />
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Tyre degradation
            </h2>
            <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
              <TyreDegradationChart stints={stints ?? []} drivers={session.drivers} />
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Lap by lap
            </h2>
            <LapTable sessionId={id} drivers={session.drivers} maxLap={maxLap || 1} />
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Ask the race engineer
            </h2>
            <RaceEngineerChat sessionKey={session.openf1SessionKey} sessionStatus={session.status} />
          </section>
        </div>
      )}
    </main>
  );
}
