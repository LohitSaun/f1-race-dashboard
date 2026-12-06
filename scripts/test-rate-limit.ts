// Tests the Postgres rate limiter directly. No LLM or OpenF1 requests are made.
// Uses a unique bucket name per run and deletes its rows at the end.
// Usage: npm run ratelimit:test
import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import { acquireRateLimit, type Rule } from "../src/lib/rateLimit";

const name = `test-${Date.now()}`;
const ipRule = (max: number, windowSeconds = 600): Rule => ({ scope: "ip", max, windowSeconds, label: `${max} per window` });
const globalRule = (max: number): Rule => ({ scope: "global", max, windowSeconds: 600, label: `${max} global` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let total = 0;
async function test(label: string, fn: () => Promise<void>) {
  total++;
  try {
    await fn();
    passed++;
    console.log(`PASS  ${label}`);
  } catch (err) {
    console.log(`FAIL  ${label}\n      ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

async function main() {
  await test("allows exactly `max` requests, then rejects with retry info", async () => {
    const rules = [ipRule(3)];
    for (let i = 0; i < 3; i++) assert.equal((await acquireRateLimit({ name, ip: "1.1.1.1", rules })).ok, true);
    const r = await acquireRateLimit({ name, ip: "1.1.1.1", rules });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.scope, "ip");
      assert.ok(r.retryAfterSeconds > 0 && r.retryAfterSeconds <= 600, `retryAfter=${r.retryAfterSeconds}`);
      assert.match(r.message, /reached the limit/);
    }
  });

  await test("a rejected request does not use up a slot", async () => {
    // ip 1.1.1.1 has 3 accepted rows in ip bucket + 3 in global; the rejected 4th must have cleaned up
    const ipRows = await prisma.rateLimitHit.count({ where: { key: { startsWith: `${name}:ip:` } } });
    assert.equal(ipRows, 3);
  });

  await test("release() gives the slot back", async () => {
    const rules = [ipRule(1)];
    const a = await acquireRateLimit({ name, ip: "2.2.2.2", rules });
    assert.equal(a.ok, true);
    assert.equal((await acquireRateLimit({ name, ip: "2.2.2.2", rules })).ok, false);
    if (a.ok) await a.release();
    assert.equal((await acquireRateLimit({ name, ip: "2.2.2.2", rules })).ok, true);
  });

  await test("different IPs have independent limits", async () => {
    const rules = [ipRule(1)];
    assert.equal((await acquireRateLimit({ name, ip: "3.3.3.3", rules })).ok, true);
    assert.equal((await acquireRateLimit({ name, ip: "3.3.3.3", rules })).ok, false);
    assert.equal((await acquireRateLimit({ name, ip: "4.4.4.4", rules })).ok, true);
  });

  await test("global limit applies across different IPs", async () => {
    const g = `${name}-g`; // fresh bucket
    const rules = [globalRule(2)];
    assert.equal((await acquireRateLimit({ name: g, ip: "5.5.5.1", rules })).ok, true);
    assert.equal((await acquireRateLimit({ name: g, ip: "5.5.5.2", rules })).ok, true);
    const r = await acquireRateLimit({ name: g, ip: "5.5.5.3", rules });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.scope, "global");
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: `${g}:` } } });
  });

  await test("10 parallel requests with max 3 -> exactly 3 accepted", async () => {
    const p = `${name}-p`;
    const rules = [ipRule(3)];
    const results = await Promise.all(Array.from({ length: 10 }, () => acquireRateLimit({ name: p, ip: "6.6.6.6", rules })));
    const accepted = results.filter((r) => r.ok).length;
    console.log(`      (accepted ${accepted} of 10)`);
    assert.equal(accepted, 3, `accepted ${accepted}, expected exactly 3`);
    const rows = await prisma.rateLimitHit.count({ where: { key: { startsWith: `${p}:ip:` } } });
    assert.equal(rows, accepted, "rejected requests must have removed their rows");
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: `${p}:` } } });
  });

  await test("slot frees up after the window passes", async () => {
    const w = `${name}-w`;
    const rules = [ipRule(1, 2)]; // 2-second window
    assert.equal((await acquireRateLimit({ name: w, ip: "7.7.7.7", rules })).ok, true);
    assert.equal((await acquireRateLimit({ name: w, ip: "7.7.7.7", rules })).ok, false);
    await sleep(2300);
    assert.equal((await acquireRateLimit({ name: w, ip: "7.7.7.7", rules })).ok, true);
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: `${w}:` } } });
  });

  await test("raw IP addresses are never stored", async () => {
    const stored = await prisma.rateLimitHit.findMany({ where: { key: { startsWith: `${name}:ip:` } } });
    assert.ok(stored.length > 0);
    for (const row of stored) assert.doesNotMatch(row.key, /\d+\.\d+\.\d+\.\d+/);
  });

  console.log(`\n${passed}/${total} passed`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: `${name}` } } });
    await prisma.$disconnect();
  });
