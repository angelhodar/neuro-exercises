import assert from "node:assert/strict";
import { test } from "node:test";
import {
  shouldContinueRefinement,
  withoutUnfinishedStep,
} from "@/app/dashboard/exercises/create/refinement-chat";

import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";

import { assistant, proposal, question } from "@/tests/support/refinement";
import type { Part } from "@/tests/support/refinement";

test("automatic continuation waits for tool answers and stops after approval", () => {
  const answered: Part = {
    ...question,
    output: { selected: ["Diez"] },
    state: "output-available",
  };
  const rejected: Part = {
    ...proposal,
    output: { accepted: false, feedback: "Cambiar" },
    state: "output-available",
  };
  const accepted: Part = {
    ...proposal,
    output: { accepted: true },
    state: "output-available",
  };
  assert.equal(
    shouldContinueRefinement({ messages: [assistant([question])] }),
    false
  );
  assert.equal(
    shouldContinueRefinement({ messages: [assistant([answered])] }),
    true
  );
  assert.equal(
    shouldContinueRefinement({ messages: [assistant([rejected])] }),
    true
  );
  assert.equal(
    shouldContinueRefinement({ messages: [assistant([accepted])] }),
    false
  );
  assert.equal(
    shouldContinueRefinement({ messages: [assistant([answered, proposal])] }),
    false
  );
  assert.equal(
    shouldContinueRefinement({
      messages: [assistant([{ text: "Done", type: "text" }])],
    }),
    false
  );
  assert.equal(
    shouldContinueRefinement({
      messages: [
        { id: "user", parts: [{ text: "Idea", type: "text" }], role: "user" },
      ],
    }),
    false
  );
});

test("continuation evaluates only the latest step, including tool errors", () => {
  const failed: Part = {
    ...question,
    errorText: "Failed",
    state: "output-error",
  };
  assert.equal(
    shouldContinueRefinement({
      messages: [assistant([proposal, { type: "step-start" }, failed])],
    }),
    true
  );
});

test("retry drops only an unfinished latest step and does not mutate history", () => {
  const text: Part = { text: "Earlier step", type: "text" };
  const messages = [assistant([text, { type: "step-start" }, question])];
  const before = structuredClone(messages);
  assert.deepEqual(withoutUnfinishedStep(messages), [assistant([text])]);
  assert.deepEqual(messages, before);
  const noMarker: ExerciseRefinementMessage[] = [
    { id: "assistant", parts: [question], role: "assistant" },
  ];
  assert.deepEqual(withoutUnfinishedStep(noMarker), []);
  const complete = [assistant([text])];
  assert.equal(withoutUnfinishedStep(complete), complete);
  assert.equal(withoutUnfinishedStep([]).length, 0);
});
