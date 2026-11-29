import assert from "node:assert/strict";
import { test } from "node:test";
import { readPiReviewReport } from "../../scripts/pi-browser-review";

const check = {
  expected: "The exercise accepts an exact match.",
  observed: "The result showed 1/1.",
  status: "pass",
  steps: ["Replay the sequence."],
};
const report = {
  configuration: check,
  playback: check,
  scoring: { ...check, score: "1/1" },
};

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
  assert.deepEqual(readPiReviewReport(piOutput(json)), report);
  assert.deepEqual(
    readPiReviewReport(piOutput(`\`\`\`json\n${json}\n\`\`\``)),
    report
  );
});

test("Pi review rejects incomplete or invalid reports", () => {
  assert.throws(
    () => readPiReviewReport(piOutput("{}", "error")),
    /without a final report/
  );
  assert.throws(() => readPiReviewReport(piOutput("{}")));
});

test("Pi review accepts a missing score only when scoring is unverified", () => {
  const unverified = {
    ...report,
    scoring: { ...check, score: null, status: "unverified" },
  };
  assert.deepEqual(
    readPiReviewReport(piOutput(JSON.stringify(unverified))),
    unverified
  );
  assert.throws(
    () =>
      readPiReviewReport(
        piOutput(
          JSON.stringify({ ...report, scoring: { ...check, score: null } })
        )
      ),
    /without observing a score/
  );
});
