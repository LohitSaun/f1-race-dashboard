import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

// Postgres-backed sliding-window rate limiter. In-memory counters don't work on Vercel (each
// serverless instance would have its own), so every accepted request is a row in RateLimitHit
// and "how many in the last N seconds" is a COUNT query.
//
// How a request is checked (acquireRateLimit), all inside ONE transaction:
//   1. take a Postgres advisory lock on each bucket (IP bucket + global bucket), so concurrent
//      requests for the same bucket are decided one at a time instead of racing
//   2. COUNT each rule's window; any rule already at its max -> reject (nothing is written)
//   3. otherwise INSERT this request's hit rows
// The lock is what makes a burst of parallel requests behave exactly: with max 3, the first 3
// get in and the rest are rejected. (An earlier insert-then-count version rejected EVERYONE
// when requests collided — safe for the quota, but wrong.) The lock is released at commit.

export interface Rule {
  /** Which bucket this rule counts: the caller's own IP, or everyone together. */
  scope: "ip" | "global";
  max: number;
  windowSeconds: number;
  /** Shown to the user, e.g. "3 questions per 10 minutes". */
  label: string;
}

export type RateLimitResult =
  | { ok: true; /** Give the slot back, e.g. when the request turned out to be invalid. */ release: () => Promise<void> }
  | { ok: false; scope: Rule["scope"]; retryAfterSeconds: number; message: string };

const MAX_WINDOW_SECONDS = 24 * 60 * 60; // rows older than this are never needed

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Limits for POST /api/race-engineer. Each question costs roughly 4-6 of the 50 free OpenRouter
 * requests per day, so 8 questions/day globally leaves headroom for retries and the other AI
 * features. Raise them with env vars (e.g. in Vercel) if you upgrade the OpenRouter plan.
 */
export function raceEngineerRules(): Rule[] {
  const burst = envInt("RACE_ENGINEER_IP_BURST", 3);
  const ipDaily = envInt("RACE_ENGINEER_IP_DAILY", 5);
  const globalDaily = envInt("RACE_ENGINEER_GLOBAL_DAILY", 8);
  return [
    { scope: "ip", max: burst, windowSeconds: 10 * 60, label: `${burst} questions per 10 minutes` },
    { scope: "ip", max: ipDaily, windowSeconds: 24 * 3600, label: `${ipDaily} questions per day` },
    { scope: "global", max: globalDaily, windowSeconds: 24 * 3600, label: `${globalDaily} questions per day across all users` },
  ];
}

/**
 * Best-effort client IP. On Vercel the platform sets x-real-ip / x-forwarded-for itself, so they
 * can be trusted there. Behind any other proxy (or locally) a client can send these headers
 * itself, so don't treat this as a security boundary — it is abuse protection.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

/** Store a hash, not the raw IP address (it's personal data and we only need equality). */
function hashIp(ip: string): string {
  const salt = process.env.RATE_LIMIT_SALT ?? "f1-race-dashboard";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

function formatWait(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  if (seconds < 90 * 60) return `${Math.ceil(seconds / 60)} minutes`;
  return `${Math.ceil(seconds / 3600)} hours`;
}

export async function acquireRateLimit(opts: {
  /** Namespace so different endpoints don't share counters, e.g. "race-engineer". */
  name: string;
  ip: string;
  rules: Rule[];
}): Promise<RateLimitResult> {
  const { name, rules } = opts;
  const keys = { ip: `${name}:ip:${hashIp(opts.ip)}`, global: `${name}:global` };
  const now = Date.now();

  const outcome = await prisma.$transaction(
    async (tx) => {
      // 1. lock both buckets, always in the same (sorted) order so two requests can't deadlock
      for (const key of [keys.ip, keys.global].sort()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      }

      // 2. is any rule already full?
      for (const rule of rules) {
        const key = keys[rule.scope];
        const since = new Date(now - rule.windowSeconds * 1000);
        const count = await tx.rateLimitHit.count({ where: { key, createdAt: { gt: since } } });
        if (count >= rule.max) return { violated: rule, ids: [] as string[] };
      }

      // 3. room everywhere: record this request in both buckets
      const hits = await tx.rateLimitHit.createManyAndReturn({
        data: [{ key: keys.ip }, { key: keys.global }],
        select: { id: true },
      });
      return { violated: null, ids: hits.map((h) => h.id) };
    },
    { timeout: 10_000 }
  );

  if (outcome.violated) {
    const rule = outcome.violated;
    const key = keys[rule.scope];
    const since = new Date(now - rule.windowSeconds * 1000);
    // When does the oldest hit in this window expire? That is when a slot frees up.
    const oldest = await prisma.rateLimitHit.findFirst({
      where: { key, createdAt: { gt: since } },
      orderBy: { createdAt: "asc" },
    });
    const retryAfterSeconds = oldest
      ? Math.max(1, Math.ceil((oldest.createdAt.getTime() + rule.windowSeconds * 1000 - now) / 1000))
      : rule.windowSeconds;
    const who = rule.scope === "ip" ? "You've" : "The Race Engineer has";
    return {
      ok: false,
      scope: rule.scope,
      retryAfterSeconds,
      message:
        `${who} reached the limit (${rule.label}). ` +
        `The Race Engineer runs on a free AI tier, so questions are limited. Try again in about ${formatWait(retryAfterSeconds)}.`,
    };
  }

  const release = async () => {
    try {
      await prisma.rateLimitHit.deleteMany({ where: { id: { in: outcome.ids } } });
    } catch (err) {
      console.warn("[rate limit] release failed:", err);
    }
  };

  // Housekeeping: drop rows no rule can still need. Fire-and-forget; failure is harmless.
  void prisma.rateLimitHit
    .deleteMany({ where: { createdAt: { lt: new Date(now - MAX_WINDOW_SECONDS * 1000) } } })
    .catch(() => {});

  return { ok: true, release };
}
