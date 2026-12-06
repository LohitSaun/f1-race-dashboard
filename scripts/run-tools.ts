// Runs every agent tool against one session and prints the output — no LLM involved.
// Usage: npm run tools:demo            (defaults to session 9839, Abu Dhabi 2025 race)
//        npm run tools:demo -- 9839    (pass another session_key)
import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { executeTool } from "../src/lib/agent/tools";

const sessionKey = Number(process.argv[2] ?? 9839);
const LECLERC = 16;

async function run(label: string, name: string, input: unknown) {
  const t0 = Date.now();
  console.log(`\n=== ${label}: ${name}(${JSON.stringify(input)})`);
  try {
    const result = await executeTool(name, input);
    const json = JSON.stringify(result, null, 2);
    console.log(json);
    console.log(`--- ${json.length} chars (compact: ${JSON.stringify(result).length}), ${Date.now() - t0}ms`);
  } catch (err) {
    console.log(`ERROR (returned to the model as the tool result): ${(err as Error).message}`);
    console.log(`--- ${Date.now() - t0}ms`);
  }
}

async function main() {
  await run("1", "getSessionInfo", { sessionKey });
  await run("2", "getDrivers", { sessionKey });
  await run("3", "getLapTimes", { sessionKey, driverNumber: LECLERC });
  await run("3b", "getLapTimes", { sessionKey, driverNumber: LECLERC, fromLap: 30, toLap: 36 });
  await run("4", "getTyreStints", { sessionKey });
  await run("4b", "getTyreStints", { sessionKey, driverNumber: LECLERC });
  await run("5", "getPitStops", { sessionKey });
  await run("6", "getPositions", { sessionKey, driverNumber: LECLERC });
  await run("6b", "getPositions", { sessionKey });
  await run("7", "getRaceControl", { sessionKey });
  await run("8", "getWeather", { sessionKey });

  // Error handling: these should produce readable messages, not crashes.
  await run("err-a", "getLapTimes", { sessionKey, driverNumber: "sixteen" });
  await run("err-b", "getLapTimes", { sessionKey, driverNumber: 99 });
  await run("err-c", "getLapTimes", { sessionKey, driverNumber: LECLERC, fromLap: 40, toLap: 10 });
  await run("err-d", "getNothing", {});
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
