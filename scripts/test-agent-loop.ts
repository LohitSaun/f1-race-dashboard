// Tests the agent loop with a FAKE model, so it costs no OpenRouter requests.
// The fake replays scripted responses and records what the loop sent. Real tools run (they
// read from the OpenF1 cache for session 9839, so run `npm run tools:demo` once first).
// Usage: npm run agent:test
import "dotenv/config";
import assert from "node:assert/strict";
import OpenAI from "openai";
import { prisma } from "../src/lib/prisma";
import { runRaceEngineer, MAX_ROUNDS, SOFT_DEADLINE_MS, type AgentEvent } from "../src/lib/agent/runAgent";

type Body = { messages: Array<Record<string, unknown>>; tool_choice?: string };
type Step = (body: Body) => unknown;

function fakeClient(steps: Step[]) {
  const calls: Body[] = [];
  const client = {
    chat: {
      completions: {
        create: async (body: Body) => {
          calls.push(JSON.parse(JSON.stringify(body))); // snapshot: the loop keeps mutating messages
          const step = steps[Math.min(calls.length - 1, steps.length - 1)];
          return step(body);
        },
      },
    },
  } as unknown as Pick<OpenAI, "chat">;
  return { client, calls };
}

const toolCall = (id: string, name: string, args: string) => ({
  id,
  type: "function" as const,
  function: { name, arguments: args },
});
const reply = (message: Record<string, unknown>, finish = "stop") => ({
  choices: [{ message: { role: "assistant", ...message }, finish_reason: finish }],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
});

let passed = 0;
let total = 0;
async function test(name: string, fn: () => Promise<void>) {
  total++;
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.log(`FAIL  ${name}\n      ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

async function main() {
  await test("parallel tools, bad args returned as errors, then final answer", async () => {
    const events: AgentEvent[] = [];
    const { client, calls } = fakeClient([
      () =>
        reply(
          {
            content: null,
            tool_calls: [
              toolCall("c1", "getDrivers", '{"sessionKey":9839}'), // valid
              toolCall("c2", "getLapTimes", '{"sessionKey":9839,"driverNumber":"sixteen"}'), // wrong type
              toolCall("c3", "getPitStops", "{not json"), // malformed JSON
              toolCall("c4", "getNothing", "{}"), // unknown tool
            ],
          },
          "tool_calls"
        ),
      () => reply({ content: "LEC pitted on lap 16." }),
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client, onEvent: (e) => events.push(e) });

    assert.equal(res.status, "answered");
    assert.equal(res.answer, "LEC pitted on lap 16.");
    assert.equal(res.llmRequests, 2);
    assert.equal(res.trace.length, 4);
    assert.deepEqual(res.trace.map((t) => t.ok), [true, false, false, false]);
    // 2nd request must contain the assistant turn + 4 tool messages with matching ids
    const second = calls[1].messages;
    const toolMsgs = second.filter((m) => m.role === "tool");
    assert.deepEqual(toolMsgs.map((m) => m.tool_call_id), ["c1", "c2", "c3", "c4"]);
    assert.match(String(toolMsgs[1].content), /Invalid arguments for getLapTimes/);
    assert.match(String(toolMsgs[2].content), /not valid JSON/);
    assert.match(String(toolMsgs[3].content), /Unknown tool/);
    // exactly one tool_start and one tool_end per call
    assert.equal(events.filter((e) => e.type === "tool_start").length, 4);
    assert.equal(events.filter((e) => e.type === "tool_end").length, 4);
    assert.deepEqual(res.usage, { promptTokens: 200, completionTokens: 40 });
    // the question is sent with the short format reminder right after it
    const userMsg = String(calls[0].messages.find((m) => m.role === "user")?.content);
    assert.match(userMsg, /Question: q\n\n\(Reply in plain prose, at most 150 words/);
    // plenty of time left, so no "answer now" nudge and tools stay allowed
    assert.equal(calls[1].tool_choice, "auto");
    assert.ok(!second.some((m) => /Time is almost up/.test(String(m.content))));
  });

  await test("past the soft deadline: next request forbids tools and tells the model to answer", async () => {
    let clock = 0; // fake clock: jumps past the deadline while the first request is "running"
    const { client, calls } = fakeClient([
      () => {
        clock = SOFT_DEADLINE_MS + 1;
        return reply({ content: null, tool_calls: [toolCall("c1", "getNothing", "{}")] }, "tool_calls");
      },
      () => reply({ content: "Answer from partial data." }),
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client, now: () => clock });
    assert.equal(res.status, "answered");
    assert.equal(res.llmRequests, 2); // stopped gathering data instead of looping on
    assert.equal(calls[0].tool_choice, "auto");
    assert.equal(calls[1].tool_choice, "none");
    const last = calls[1].messages[calls[1].messages.length - 1];
    assert.equal(last.role, "user");
    assert.match(String(last.content), /Time is almost up/);
  });

  await test(`stops after ${MAX_ROUNDS} rounds; last round forbids tools`, async () => {
    const { client, calls } = fakeClient([
      () => reply({ content: null, tool_calls: [toolCall("x", "getWeather", '{"sessionKey":9839}')] }, "tool_calls"),
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client });
    assert.equal(res.status, "max_rounds");
    assert.equal(res.llmRequests, MAX_ROUNDS);
    assert.deepEqual(calls.map((c) => c.tool_choice), [...Array(MAX_ROUNDS - 1).fill("auto"), "none"]);
  });

  await test("model that obeys tool_choice none gives a final answer on the last round", async () => {
    const { client } = fakeClient([
      (b) =>
        b.tool_choice === "none"
          ? reply({ content: "Best effort answer." })
          : reply({ content: null, tool_calls: [toolCall("x", "getWeather", '{"sessionKey":9839}')] }, "tool_calls"),
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client });
    assert.equal(res.status, "answered");
    assert.equal(res.llmRequests, MAX_ROUNDS);
  });

  await test("429 daily limit -> clear message, no crash", async () => {
    const { client } = fakeClient([
      () => {
        throw OpenAI.APIError.generate(
          429,
          { message: "Rate limit exceeded: free-models-per-day" },
          "429 Rate limit exceeded: free-models-per-day",
          new Headers()
        );
      },
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client });
    assert.equal(res.status, "rate_limited");
    assert.match(res.answer, /Daily AI limit reached/);
    assert.equal(res.llmRequests, 1);
  });

  await test("429 shared-pool congestion -> 'busy' message, not 'daily'", async () => {
    const { client } = fakeClient([
      () => {
        throw OpenAI.APIError.generate(429, { message: "provider returned error" }, "429 upstream busy", new Headers());
      },
    ]);
    const res = await runRaceEngineer({ question: "q", sessionKey: 9839, client });
    assert.equal(res.status, "rate_limited");
    assert.match(res.answer, /busy/);
    assert.doesNotMatch(res.answer, /Daily AI limit/);
  });

  await test("other API error (500) and empty answer -> status error, no crash", async () => {
    const a = fakeClient([() => { throw OpenAI.APIError.generate(500, { message: "boom" }, "500 boom", new Headers()); }]);
    const r1 = await runRaceEngineer({ question: "q", sessionKey: 9839, client: a.client });
    assert.equal(r1.status, "error");
    const b = fakeClient([() => reply({ content: "" }, "length")]);
    const r2 = await runRaceEngineer({ question: "q", sessionKey: 9839, client: b.client });
    assert.equal(r2.status, "error");
    assert.match(r2.answer, /no answer/);
  });

  console.log(`\n${passed}/${total} passed`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
