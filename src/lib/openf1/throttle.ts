// Client-side rate limiter for OpenF1's free tier: max 3 requests/second and 30 requests/minute.
// `await throttle()` before every request; it resolves once sending is within both limits.
//
// Limitation: this is in-memory, so it only governs one server process. On Vercel several
// instances could together exceed the limit — the Postgres cache (cache.ts) is what keeps the
// real request count low there. A 429 is still retried with backoff in client.ts as a backstop.

const MAX_PER_SECOND = 3;
const MAX_PER_MINUTE = 30;

// Timestamps (ms) of recent requests, oldest first. Only the last 60s are kept.
const recent: number[] = [];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function throttle(): Promise<void> {
  for (;;) {
    const now = Date.now();
    while (recent.length > 0 && now - recent[0] > 60_000) recent.shift();

    let waitMs = 0;
    if (recent.length >= MAX_PER_MINUTE) {
      // Wait until the oldest request in the window is more than a minute old.
      waitMs = Math.max(waitMs, recent[0] + 60_000 - now);
    }
    const inLastSecond = recent.filter((t) => now - t < 1000);
    if (inLastSecond.length >= MAX_PER_SECOND) {
      waitMs = Math.max(waitMs, inLastSecond[0] + 1000 - now);
    }

    if (waitMs <= 0) {
      recent.push(now);
      return;
    }
    await sleep(waitMs + 10); // small margin, then re-check (other callers may have gone first)
  }
}
