# F1 Race Dashboard

A live F1 race weekend dashboard: speed traces, tyre degradation, track evolution, and
lap-by-lap timing, backed by [OpenF1](https://openf1.org) and
[Jolpica](https://github.com/jolpica/jolpica-f1).

## Stack

Next.js 15 (App Router) · Prisma + PostgreSQL · TanStack React Query · Recharts · Tailwind CSS ·
Zod

## Local development

### 1. Database

Any Postgres works — a real [Neon](https://neon.tech) / [Supabase](https://supabase.com)
project, or Prisma's own local dev server (no Docker required):

```bash
npx prisma dev -d
```

That prints a `DATABASE_URL` to use locally (defaults to
`postgres://postgres:postgres@localhost:51214/template1?sslmode=disable&pgbouncer=true` — note
the **`pgbouncer=true`** param is required against this local server, or Prisma throws
`prepared statement "s0" already exists` on repeated queries).

### 2. Environment

```bash
cp .env.example .env
# fill in DATABASE_URL and CRON_SECRET
```

`CRON_SECRET` can be anything for local dev — it's the header the external cron (see below)
must send to hit the ingestion endpoint.

### 3. Install, migrate, seed

```bash
npm install
npm run db:migrate   # applies prisma/migrations
npm run db:seed      # pulls the 2024 Monaco GP from OpenF1 into your DB
```

The seed script is fully idempotent (everything is an upsert) — safe to re-run if it gets
interrupted partway (OpenF1 rate-limits at 30 req/min, so a full weekend backfill with
telemetry can take a while).

### 4. Run

```bash
npm run dev
```

## How ingestion works

`src/lib/ingest/` polls OpenF1, not the client — the browser only ever talks to our own
`/api/*` routes.

- `POST /api/ingest/poll` — the endpoint an external cron hits every 30-60s. Protected by an
  `x-cron-secret` header checked against `CRON_SECRET`. It detects the current/upcoming
  meeting via `/sessions?meeting_key=latest`, and for whichever session is live or just
  completed, pulls fresh laps/stints/telemetry. Sessions already marked `COMPLETED` in the DB
  are skipped, so a cron running indefinitely doesn't keep re-pulling old data.
- `POST /api/ingest/refresh` — the same poll, triggered by the "Refresh now" button in the UI.
  No secret required since it's a same-origin call from our own app, not an external caller.

Vercel's free tier only supports daily cron, which is too coarse for live-session polling.
Use an external scheduler instead:

- **cron-job.org** — a job hitting `POST https://your-app.vercel.app/api/ingest/poll` with
  header `x-cron-secret: <your secret>` every 30-60s.
- **GitHub Actions** — a scheduled workflow with `curl -X POST -H "x-cron-secret: ${{ secrets.CRON_SECRET }}" https://your-app.vercel.app/api/ingest/poll`
  on a `schedule` cron trigger (GitHub's minimum interval is 5 minutes, coarser than
  cron-job.org — fine between sessions, less ideal mid-session).

## Deployment

1. **App** — deploy to [Vercel](https://vercel.com). Set `DATABASE_URL` and `CRON_SECRET` as
   project environment variables.
2. **Database** — [Neon](https://neon.tech) or [Supabase](https://supabase.com); either works
   with the schema as-is (plain `postgresql` provider, no driver adapter needed). Run
   `npx prisma migrate deploy` against the production `DATABASE_URL` before first deploy.
3. **Cron** — point cron-job.org (or a GitHub Actions schedule) at
   `POST /api/ingest/poll` as described above.

Everything in this stack has a free tier — Vercel, Neon/Supabase, and the OpenF1/Jolpica APIs
are all free to use, so running this project costs nothing.

## Project layout

```
src/lib/openf1/      OpenF1 API client + Zod types + OpenF1 quirk handling (retries, 404s)
src/lib/jolpica/      Jolpica calendar client (round numbers, circuit metadata)
src/lib/ingest/       Upsert logic + the polling orchestrator
src/app/api/          Route handlers the client fetches — never OpenF1 directly
src/app/(pages)       Weekend selector → weekend page (track evolution) → session page
                       (speed comparison, tyre degradation, lap table)
prisma/schema.prisma   RaceWeekend, Session, Driver, Lap, TyreStint, Telemetry
prisma/seed.ts         Seeds one full weekend (2024 Monaco GP) for local dev/testing
```
