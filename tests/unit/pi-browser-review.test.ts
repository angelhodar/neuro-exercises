import assert from "node:assert/strict";
import { test } from "node:test";
import { readPiAnswer } from "../../lib/ai/functional-review/pi-runtime";

const report = { summary: "The exercise accepts an exact match." };

function piOutput(text: string, stopReason = "stop") {
  return [
    { type: "session", version: 3 },
    {
      message: { content: [], role: "assistant", stopReason: "toolUse" },
      type: "message_end",
    },
    {
      message: {
        content: [{ text, type: "text" }],
        role: "assistant",
        stopReason,
      },
      type: "message_end",
    },
    { aborted: false, type: "agent_settled" },
  ]
    .map((event) => JSON.stringify(event))
    .join("\n");
}

test("Pi review accepts a raw or fenced JSON final message", () => {
  const json = JSON.stringify(report, null, 2);
  assert.deepEqual(readPiAnswer(piOutput(json)), report);
  assert.deepEqual(
    readPiAnswer(piOutput(`\`\`\`json\n${json}\n\`\`\``)),
    report
  );
});

test("Pi review rejects an unsuccessful final message or malformed JSON", () => {
  assert.throws(
    () => readPiAnswer(piOutput("{}", "error")),
    /without a final report/
  );
  assert.throws(() => readPiAnswer(piOutput("{")), SyntaxError);
});
