// Asks the real agent ONE question and prints the answer plus the tool-call trace.
// This spends real OpenRouter requests (free tier: 50/day), so it runs a single question.
// Usage: npm run agent:ask -- "Your question" [sessionKey]     (sessionKey defaults to 9839)
import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { runRaceEngineer, AGENT_MODEL } from "../src/lib/agent/runAgent";

async function main() {
  const question = process.argv[2];
  const sessionKey = Number(process.argv[3] ?? 9839);
  if (!question) {
    console.error('Usage: npm run agent:ask -- "Your question" [sessionKey]');
    process.exit(1);
  }

  console.log(`Model: ${AGENT_MODEL}\nSession: ${sessionKey}\nQuestion: ${question}\n`);
  const res = await runRaceEngineer({
    question,
    sessionKey,
    onEvent: (e) => {
      if (e.type === "thinking") console.log(`  [round ${e.round}] thinking...`);
      if (e.type === "tool_end")
        console.log(`  [round ${e.round}] ${e.ok ? "ok " : "ERR"} ${e.name} (${e.durationMs}ms): ${e.summary}`);
    },
  });

  console.log("\n=== TRACE");
  for (const t of res.trace) {
    console.log(`round ${t.round} ${t.ok ? "ok " : "ERR"} ${t.name}(${JSON.stringify(t.input)}) -> ${t.summary}`);
  }
  console.log(`\n=== ANSWER (status: ${res.status})\n${res.answer}`);
  console.log(
    `\n=== USAGE: ${res.llmRequests} LLM request(s), ${res.rounds} round(s), ` +
      `${res.usage.promptTokens} prompt + ${res.usage.completionTokens} completion tokens`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
