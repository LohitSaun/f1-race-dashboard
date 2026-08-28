# F1 Race Dashboard

A live F1 race weekend dashboard: speed traces, tyre degradation, track evolution, and
lap-by-lap timing, backed by [OpenF1](https://openf1.org) and
[Jolpica](https://github.com/jolpica/jolpica-f1) — plus an AI "Race Engineer" that writes a
post-session debrief and answers free-form questions about a session.

## Stack

Next.js 15 (App Router) · Prisma + PostgreSQL · TanStack React Query · Recharts · Tailwind CSS ·
`openai` SDK (pointed at [OpenRouter](https://openrouter.ai)'s free-tier models) · Zod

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
# fill in DATABASE_URL, OPENROUTER_API_KEY, and CRON_SECRET
```

Get an `OPENROUTER_API_KEY` free at [openrouter.ai/keys](https://openrouter.ai/keys) — no
payment method required. `CRON_SECRET` can be anything for local dev — it's the header the
external cron (see below) must send to hit the ingestion endpoint.

### 3. Install, migrate, seed

```bash
npm install
npm run db:migrate   # applies prisma/migrations
npm run db:seed      # pulls the 2024 Monaco GP from OpenF1 into your DB
```

The seed script is fully idempotent (everything is an upsert) — safe to re-run if it gets
interrupted partway (OpenF1 rate-limits at 30 req/min, so a full weekend backfill with
telemetry can take a while). It never calls the AI — summaries are only generated on demand
(the "Generate AI summary" button) or automatically when a session completes via live polling.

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
- When a session transitions to `COMPLETED`, an AI summary is generated automatically
  (best-effort — a missing/invalid `OPENROUTER_API_KEY` or a rate-limited free model won't
  fail the ingestion poll).

Vercel's free tier only supports daily cron, which is too coarse for live-session polling.
Use an external scheduler instead:

- **cron-job.org** — a job hitting `POST https://your-app.vercel.app/api/ingest/poll` with
  header `x-cron-secret: <your secret>` every 30-60s.
- **GitHub Actions** — a scheduled workflow with `curl -X POST -H "x-cron-secret: ${{ secrets.CRON_SECRET }}" https://your-app.vercel.app/api/ingest/poll`
  on a `schedule` cron trigger (GitHub's minimum interval is 5 minutes, coarser than
  cron-job.org — fine between sessions, less ideal mid-session).

## AI Race Engineer

Uses [OpenRouter](https://openrouter.ai) rather than calling a model provider directly, so
the AI features can run on OpenRouter's free-tier models (`:free` suffix) at zero cost —
`src/lib/ai/client.ts` is just the `openai` SDK pointed at OpenRouter's API. Defaults to
`nvidia/nemotron-3-super-120b-a12b:free`; override with `OPENROUTER_MODEL` if you'd rather use
a different free model (current list: https://openrouter.ai/models?max_price=0).

**Free models share capacity** across every OpenRouter user on that model — a 429 with
`"limit_source": "upstream_provider_shared_pool"` means the model is busy right now, not that
your account's quota is used up. The client retries automatically (`maxRetries: 5`), but if a
specific free model is consistently congested, switching `OPENROUTER_MODEL` to a different one
is usually faster than waiting it out.

**Free-tier limits**: 20 requests/minute, 50/day (1000/day if the OpenRouter account has ever
added $10+ in credits). Fine for personal use — one summary per completed session, plus
occasional chat questions.

## Deployment

1. **App** — deploy to [Vercel](https://vercel.com). Set `DATABASE_URL`, `OPENROUTER_API_KEY`,
   and `CRON_SECRET` as project environment variables.
2. **Database** — [Neon](https://neon.tech) or [Supabase](https://supabase.com); either works
   with the schema as-is (plain `postgresql` provider, no driver adapter needed). Run
   `npx prisma migrate deploy` against the production `DATABASE_URL` before first deploy.
3. **Cron** — point cron-job.org (or a GitHub Actions schedule) at
   `POST /api/ingest/poll` as described above.

Everything in this stack has a free tier — Vercel, Neon/Supabase, OpenF1/Jolpica, and
OpenRouter's free models are all free to use, so running this project costs nothing.

## Project layout

```
src/lib/openf1/      OpenF1 API client + Zod types + OpenF1 quirk handling (retries, 404s)
src/lib/jolpica/      Jolpica calendar client (round numbers, circuit metadata)
src/lib/ingest/       Upsert logic + the polling orchestrator
src/lib/ai/           Session-context builder, AI summary generation, OpenRouter client
src/app/api/          Route handlers the client fetches — never OpenF1 directly
src/app/(pages)       Weekend selector → weekend page (track evolution) → session page
                       (speed comparison, tyre degradation, lap table, AI summary + chat)
prisma/schema.prisma   RaceWeekend, Session, Driver, Lap, TyreStint, Telemetry, AISummary
prisma/seed.ts         Seeds one full weekend (2024 Monaco GP) for local dev/testing
```
