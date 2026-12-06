import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Postgres cache of raw OpenF1 responses, keyed by full request URL (see OpenF1Cache in the
// Prisma schema). No expiry: only use it for historical data, which never changes.
// A cache failure must never break a request, so both functions swallow DB errors.

/** Returns the cached JSON body, or undefined on a miss (an empty array `[]` is a valid hit). */
export async function readCache(url: string): Promise<unknown | undefined> {
  try {
    const row = await prisma.openF1Cache.findUnique({ where: { url } });
    return row ? row.body : undefined;
  } catch (err) {
    console.warn("[openf1 cache] read failed, falling through to network:", err);
    return undefined;
  }
}

export async function writeCache(url: string, body: unknown): Promise<void> {
  try {
    const json = body as Prisma.InputJsonValue;
    await prisma.openF1Cache.upsert({
      where: { url },
      create: { url, body: json },
      update: { body: json, fetchedAt: new Date() },
    });
  } catch (err) {
    console.warn("[openf1 cache] write failed:", err);
  }
}
