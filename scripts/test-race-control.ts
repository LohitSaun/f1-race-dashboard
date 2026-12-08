// Tests the race-control summariser with FAKE events (no network, no database, no AI requests).
// The events copy the shape of a real race log: a flood of lap-1 flag chatter first, and the
// events that actually explain the race (red flag, VSCs, penalties) much later.
// Usage: npm run racecontrol:test
import assert from "node:assert/strict";
import { summariseRaceControl, buildNameMap, MAX_EVENTS } from "../src/lib/agent/tools/raceControlSummary";
import type { OpenF1RaceControl } from "../src/lib/openf1/types";

let clock = 0;
function ev(p: Partial<OpenF1RaceControl> & { lap_number: number | null }): OpenF1RaceControl {
  clock++; // strictly increasing timestamps, so time order is unambiguous
  const date = new Date(Date.UTC(2026, 0, 1, 14, 0, 0) + clock * 1000).toISOString();
  return { date, session_key: 1, category: "Other", ...p };
}
const other = (lap: number, message: string) => ev({ lap_number: lap, category: "Other", message });
const yellow = (lap: number, sector: number, flag = "DOUBLE YELLOW") =>
  ev({ lap_number: lap, category: "Flag", flag, scope: "Sector", sector, message: `${flag} IN TRACK SECTOR ${sector}` });
const safetyCar = (lap: number, message: string) => ev({ lap_number: lap, category: "SafetyCar", message });

/** A realistic race log, built so the important events come AFTER a lot of lap-1 noise. */
function raceLog(): OpenF1RaceControl[] {
  const log: OpenF1RaceControl[] = [];
  for (let s = 1; s <= 20; s++) log.push(yellow(1, s)); // 20 lap-1 sector yellows
  for (const m of ["AWNINGS MAY BE USED", "LOW GRIP CONDITIONS", "PIT EXIT CLOSED", "OVERTAKE DISABLED", "RISK OF RAIN FOR THE F1 RACE IS 30%"])
    log.push(other(1, m));
  for (const car of [["23", "ALB"], ["3", "VER"], ["55", "SAI"], ["44", "HAM"], ["43", "COL"]]) {
    log.push(other(1, `INCIDENT INVOLVING CAR ${car[0]} (${car[1]}) NOTED - FAILING TO FOLLOW RACE DIRECTORS INSTRUCTIONS`));
    log.push(other(1, `FIA STEWARDS: INCIDENT INVOLVING CAR ${car[0]} (${car[1]}) REVIEWED NO FURTHER INVESTIGATION - FAILING TO FOLLOW RACE DIRECTORS INSTRUCTIONS`));
  }
  log.push(other(1, "SAFETY CAR LIGHTS ON")); // formation-lap light check, NOT a safety car
  log.push(other(2, "RED FLAG - RACE SUSPENDED"));
  log.push(other(3, "RACE WILL RESUME AT 15:33"));
  log.push(other(5, "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - YELLOW FLAG INFRINGEMENT (15:04:49)"));
  log.push(other(6, "CAR 27 (HUL) TIME 1:23.646 DELETED - TRACK LIMITS AT TURN 3 LAP 5 15:40:03"));
  log.push(other(41, "CAR 27 (HUL) TIME 1:17.960 DELETED - TRACK LIMITS AT TURN 3 LAP 40 16:26:10"));
  log.push(other(21, "CAR 18 (STR) TIME 1:19.923 DELETED - TRACK LIMITS AT TURN 3 LAP 20 16:00:15"));
  log.push(safetyCar(55, "VSC DEPLOYED"));
  log.push(safetyCar(57, "VSC ENDING"));
  log.push(other(68, "FIA STEWARDS: 10 SECOND TIME PENALTY FOR CAR 43 (COL) - YELLOW FLAG INFRINGEMENT (16:44:04)"));
  log.push(safetyCar(70, "VSC DEPLOYED"));
  log.push(safetyCar(70, "VSC ENDING"));
  log.push(other(71, "FIA STEWARDS: 10 SECOND TIME PENALTY FOR CAR 55 (SAI) - CAUSING A COLLISION (17:04:55)"));
  log.push(ev({ lap_number: 72, category: "Flag", flag: "CHEQUERED", scope: "Track", message: "CHEQUERED FLAG" }));
  return log;
}

let passed = 0;
let total = 0;
function test(name: string, fn: () => void) {
  total++;
  try {
    fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.log(`FAIL  ${name}\n      ${(err as Error).message}`);
    process.exitCode = 1;
  }
}
const messages = (r: ReturnType<typeof summariseRaceControl>) => r.events.map((e) => e.message ?? "");

test("late race-defining events survive the lap-1 flood (the bug)", () => {
  const r = summariseRaceControl(raceLog());
  const text = messages(r).join("\n");
  assert.match(text, /RED FLAG - RACE SUSPENDED/);
  assert.equal(messages(r).filter((m) => /^VSC (DEPLOYED|ENDING)$/.test(m)).length, 4);
  assert.match(text, /10 SECOND TIME PENALTY FOR CAR 43/);
  assert.match(text, /10 SECOND TIME PENALTY FOR CAR 55 \(SAI\) - CAUSING A COLLISION/);
  assert.match(text, /DRIVE THROUGH PENALTY FOR CAR 41/);
  assert.ok(r.events.some((e) => e.flag === "CHEQUERED"));
});

test("safety car count is real: formation-lap 'SAFETY CAR LIGHTS ON' is ignored", () => {
  const r = summariseRaceControl(raceLog());
  assert.equal(r.safetyCarMessages, 4);
  assert.ok(!messages(r).some((m) => /LIGHTS/.test(m)));
});

test("20 sector yellows become ONE line for lap 1, with the real count", () => {
  const r = summariseRaceControl(raceLog());
  assert.equal(r.yellowFlagMessages, 20);
  const yellows = r.events.filter((e) => e.type === "Flag" && /yellow/i.test(e.flag ?? ""));
  assert.equal(yellows.length, 1);
  assert.equal(yellows[0].lap, 1);
  assert.match(yellows[0].message ?? "", /^20 yellow\/double-yellow flag message\(s\) in track sectors 1, 2, 3/);
});

test("routine chatter (DRS, grip, pit exit, rain risk) is dropped", () => {
  const text = messages(summariseRaceControl(raceLog())).join("\n");
  assert.doesNotMatch(text, /AWNINGS|GRIP|PIT EXIT|OVERTAKE|RISK OF RAIN/);
});

test("track-limit deletions are summarised per driver, using the offence lap", () => {
  const r = summariseRaceControl(raceLog());
  assert.deepEqual(r.trackLimitDeletions, [
    { driver: "HUL", count: 2, laps: [5, 40] },
    { driver: "STR", count: 1, laps: [20] },
  ]);
  assert.ok(!messages(r).some((m) => /TRACK LIMITS/.test(m)), "deletions must not clutter the event list");
});

test("events come back in time order, with 'FIA STEWARDS:' and clock times stripped", () => {
  const r = summariseRaceControl(raceLog());
  const laps = r.events.map((e) => e.lap ?? 0);
  assert.deepEqual(laps, [...laps].sort((a, b) => a - b));
  const penalty = messages(r).find((m) => /LIN/.test(m) && /DRIVE THROUGH/.test(m));
  assert.equal(penalty, "DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - YELLOW FLAG INFRINGEMENT");
});

test("over the cap: low-ranked noise is dropped, never the safety cars; omitted is reported", () => {
  const log: OpenF1RaceControl[] = [];
  for (let i = 1; i <= 80; i++) log.push(other(1 + (i % 5), `INCIDENT INVOLVING CAR ${i} (X${i}) NOTED - TEST`)); // 80 distinct rank-3 events
  log.push(safetyCar(55, "SAFETY CAR DEPLOYED"), safetyCar(58, "SAFETY CAR IN THIS LAP"));
  const r = summariseRaceControl(log);
  assert.equal(r.events.length, MAX_EVENTS);
  assert.equal(r.omitted, 82 - MAX_EVENTS);
  assert.match(r.omittedNote ?? "", /fromLap\/toLap/);
  assert.ok(messages(r).includes("SAFETY CAR DEPLOYED") && messages(r).includes("SAFETY CAR IN THIS LAP"));
});

test("fromLap/toLap keeps only that stretch", () => {
  const r = summariseRaceControl(raceLog(), { fromLap: 50, toLap: 60 });
  assert.deepEqual(messages(r), ["VSC DEPLOYED", "VSC ENDING"]);
  assert.equal(r.yellowFlagMessages, 0);
  assert.equal(r.omitted, 0);
  assert.equal(r.omittedNote, undefined);
});

test("duplicate messages on the same lap are collapsed", () => {
  const r = summariseRaceControl([other(9, "INCIDENT INVOLVING CAR 5 (BOR) NOTED - TEST"), other(9, "INCIDENT INVOLVING CAR 5 (BOR) NOTED - TEST")]);
  assert.equal(r.events.length, 1);
});

// The real driver list for the case that went wrong: the model expanded ALB to Alonso (ALO) and
// LIN to Lawson (LAW). The tool now spells names out so the model never has to guess.
const drivers = [
  { acronym: "ALB", name: "Alexander ALBON" },
  { acronym: "ALO", name: "Fernando ALONSO" },
  { acronym: "LIN", name: "Arvid LINDBLAD" },
  { acronym: "LAW", name: "Liam LAWSON" },
  { acronym: "COL", name: "Franco COLAPINTO" },
  { acronym: "VER", name: "Max VERSTAPPEN" },
];

test("buildNameMap title-cases OpenF1's SURNAME style", () => {
  const m = buildNameMap(drivers);
  assert.equal(m.get("VER"), "Max Verstappen");
  assert.equal(m.get("LIN"), "Arvid Lindblad");
});

test("driver codes in messages become full names (ALB is Albon, not Alonso; LIN is not Lawson)", () => {
  const log = [
    other(1, "INCIDENT INVOLVING CAR 23 (ALB) NOTED - FAILING TO FOLLOW RACE DIRECTORS INSTRUCTIONS"),
    other(5, "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - YELLOW FLAG INFRINGEMENT (15:04:49)"),
    other(7, "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 43 (COL) - YELLOW FLAG INFRINGEMENT (15:04:50)"),
    other(70, "FIA STEWARDS: 10 SECOND TIME PENALTY FOR CAR 30 (LAW) - YELLOW FLAG INFRINGEMENT (16:44:04)"),
    other(71, "TURN 1 INCIDENT INVOLVING CARS 55 (SAI) AND 23 (ALB) NOTED - CAUSING A COLLISION (17:04:55)"),
  ];
  const text = messages(summariseRaceControl(log, {}, buildNameMap([...drivers, { acronym: "SAI", name: "Carlos SAINZ" }]))).join("\n");
  assert.match(text, /CAR 23 \(Alexander Albon\) NOTED/);
  assert.match(text, /DRIVE THROUGH PENALTY FOR CAR 41 \(Arvid Lindblad\)/);
  assert.match(text, /DRIVE THROUGH PENALTY FOR CAR 43 \(Franco Colapinto\)/);
  assert.match(text, /10 SECOND TIME PENALTY FOR CAR 30 \(Liam Lawson\)/);
  assert.match(text, /CARS 55 \(Carlos Sainz\) AND 23 \(Alexander Albon\)/);
  assert.doesNotMatch(text, /Alonso|\([A-Z]{3}\)/); // no leftover codes, and nobody swapped for Alonso
});

test("track-limit list uses full names too", () => {
  const log = [other(6, "CAR 27 (HUL) TIME 1:23.646 DELETED - TRACK LIMITS AT TURN 3 LAP 5 15:40:03"), other(50, "CAR 41 (LIN) TIME 1:30.000 DELETED - TRACK LIMITS AT TURN 3 LAP 49 16:00:00")];
  const r = summariseRaceControl(log, {}, buildNameMap(drivers));
  assert.deepEqual(r.trackLimitDeletions, [
    { driver: "Arvid Lindblad", count: 1, laps: [49] },
    { driver: "HUL", count: 1, laps: [5] }, // not in the driver list: keeps its code rather than guessing
  ]);
});

test("without a driver list the tool still works and keeps the codes", () => {
  const r = summariseRaceControl([other(5, "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - TEST")]);
  assert.equal(r.events[0].message, "DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - TEST");
});

console.log(`\n${passed}/${total} passed`);
