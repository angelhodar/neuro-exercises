import assert from "node:assert/strict";
import { test } from "node:test";

import { getRefinementState } from "@/app/dashboard/exercises/create/refinement-view-state";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import {
  applyRefinementAction,
  getDraftStep,
} from "@/lib/ai/agents/refiner/brief-approval";
import { proposeExerciseBriefOutputSchema } from "@/lib/ai/agents/refiner/tools/propose-exercise-brief";
import {
  exerciseRevisionSchema,
  MAX_BRIEF_FEEDBACK_LENGTH,
} from "@/lib/schemas/exercise-refinement";

import {
  assistant,
  brief,
  proposal,
  question,
} from "@/tests/support/refinement";
import type { Part } from "@/tests/support/refinement";

function state(messages: ExerciseRefinementMessage[]) {
  return getRefinementState({
    creating: false,
    hasError: false,
    messages,
    status: "ready",
  });
}

test("legacy text-only or failed steps can continue but cannot approve an earlier brief", () => {
  for (const part of [
    { type: "text", text: "Hola" },
    { ...question, state: "output-error", errorText: "failed" },
  ] satisfies Part[]) {
    const messages = [assistant([proposal, { type: "step-start" }, part])];
    assert.equal(state(messages).type, "interrupted");
    const continued = applyRefinementAction(messages, { type: "continue" });
    assert.ok(continued);
    assert.equal(state(continued).displayBrief, undefined);
    assert.equal(state(messages).displayBrief, proposal);
  }
});

test("answers must match the pending question and its selection rules", () => {
  const messages = [
    assistant([
      {
        ...question,
        input: { ...question.input, options: [{ label: "A" }, { label: "B" }] },
      },
    ]),
  ];
  const answer = (selected: string[], toolCallId = question.toolCallId) =>
    applyRefinementAction(messages, {
      type: "answer",
      answer: { selected },
      toolCallId,
    });
  for (const invalid of [[], ["A", "B"], ["C"], ["A", "A"]]) {
    assert.equal(answer(invalid), undefined);
  }
  assert.equal(answer(["A"], "unrelated"), undefined);
  assert.equal(
    applyRefinementAction(messages, { type: "continue" }),
    undefined
  );
  assert.equal(
    applyRefinementAction(messages, { type: "revise", feedback: "change" }),
    undefined
  );
  const updated = answer(["A"]);
  assert.ok(updated);
  assert.equal(state(updated).type, "interrupted");
  assert.equal(state(messages).type, "question");
});

test("multiple questions are answered in sequence and supersede a simultaneous proposal", () => {
  const messages = [
    assistant([question, { ...question, toolCallId: "second" }, proposal]),
  ];
  const first = applyRefinementAction(messages, {
    type: "answer",
    toolCallId: question.toolCallId,
    answer: { freeText: "one", selected: [] },
  });
  assert.ok(first);
  assert.equal(state(first).questionId, "second");
  const last = applyRefinementAction(first, {
    type: "answer",
    toolCallId: "second",
    answer: { freeText: "two", selected: [] },
  });
  assert.ok(last);
  assert.equal(state(last).type, "interrupted");
  assert.equal(state(last).displayBrief, undefined);
});

test("valid revision feedback fits the tool output schema and is trimmed", () => {
  const input = exerciseRevisionSchema.parse({
    feedback: "  Aumenta la dificultad  ",
  });
  assert.equal(input.feedback, "Aumenta la dificultad");
  assert.ok(
    proposeExerciseBriefOutputSchema.safeParse({
      accepted: false,
      feedback: input.feedback,
    }).success
  );
  assert.ok(
    exerciseRevisionSchema.safeParse({
      feedback: "x".repeat(MAX_BRIEF_FEEDBACK_LENGTH),
    }).success
  );
});

test("empty or oversized feedback is rejected before the proposed brief changes", () => {
  const messages = [assistant([proposal])];
  assert.equal(
    exerciseRevisionSchema.safeParse({ feedback: " " }).success,
    false
  );
  assert.equal(
    exerciseRevisionSchema.safeParse({
      feedback: "x".repeat(MAX_BRIEF_FEEDBACK_LENGTH + 1),
    }).success,
    false
  );
  assert.equal(state(messages).displayBrief, proposal);
  assert.equal(state(messages).canUseBrief, true);
});

test("a brief is actionable only when no sibling question is pending", () => {
  const pending = state([assistant([question, proposal])]);
  assert.equal(pending.displayBrief, proposal);
  assert.equal(pending.type, "question");
  assert.equal(pending.canUseBrief, false);

  const answered: Part = {
    input: { question: "¿Cuántos intentos?" },
    output: { freeText: "Diez", selected: [] },
    state: "output-available",
    toolCallId: "question-1",
    type: "tool-askUserQuestion",
  };
  assert.equal(state([assistant([answered, proposal])]).canUseBrief, true);
});

test("unfinished questions in earlier steps also prevent approval", () => {
  const result = state([
    assistant([question, { type: "step-start" }, proposal]),
  ]);
  assert.equal(result.canUseBrief, false);
});

test("a rejected proposal stays visible during clarification and revision", () => {
  const rejected: Part = {
    input: { brief },
    output: { accepted: false, feedback: "Aumenta la dificultad" },
    state: "output-available",
    toolCallId: "brief-1",
    type: "tool-proposeExerciseBrief",
  };
  const streaming: Part = {
    state: "input-streaming",
    toolCallId: "brief-2",
    type: "tool-proposeExerciseBrief",
  };
  const clarifying = state([
    assistant([rejected, { type: "step-start" }, question]),
  ]);
  assert.equal(clarifying.displayBrief, rejected);
  assert.equal(clarifying.type, "question");
  assert.equal(clarifying.canUseBrief, false);

  const answered: Part = {
    ...question,
    output: { selected: ["Diez"] },
    state: "output-available",
  };
  const result = getRefinementState({
    creating: false,
    hasError: false,
    messages: [
      assistant([
        rejected,
        { type: "step-start" },
        answered,
        { type: "step-start" },
        streaming,
      ]),
    ],
    status: "streaming",
  });
  assert.equal(result.displayBrief, rejected);
  assert.equal(result.type, "generating");
  assert.equal(result.canUseBrief, false);

  const replacement: Part = {
    input: {
      brief: { ...brief, difficultyAndProgression: "Dificultad creciente" },
    },
    state: "input-available",
    toolCallId: "brief-2",
    type: "tool-proposeExerciseBrief",
  };
  const finished = state([
    assistant([
      rejected,
      { type: "step-start" },
      answered,
      { type: "step-start" },
      replacement,
    ]),
  ]);
  assert.equal(finished.displayBrief, replacement);
  assert.equal(finished.canUseBrief, true);
});

for (const flags of [
  { status: "submitted" },
  { status: "streaming" },
  { status: "error" },
  { creating: true },
  { hasError: true },
  { conflict: true },
] as const) {
  test(`brief actions are locked with ${JSON.stringify(flags)}`, () => {
    const result = getRefinementState({
      creating: false,
      hasError: false,
      messages: [assistant([proposal])],
      status: "ready",
      ...flags,
    });
    assert.equal(result.canUseBrief, false);
  });
}

test("an older brief is not actionable after a newer assistant response", () => {
  const result = state([
    assistant([proposal]),
    assistant([{ text: "Revisando...", type: "text" }], "assistant-2"),
  ]);
  assert.equal(result.displayBrief, proposal);
  assert.equal(result.type, "interrupted");
  assert.equal(result.canUseBrief, false);
});

test("a new user message also prevents approving an older proposal", () => {
  const result = state([
    assistant([proposal]),
    {
      id: "new-request",
      parts: [{ text: "Cambia los estímulos", type: "text" }],
      role: "user",
    },
  ]);
  assert.equal(result.displayBrief, proposal);
  assert.equal(result.canUseBrief, false);
});

test("a resolved proposal in the latest message supersedes an earlier pending proposal", () => {
  const resolved: Part = {
    ...proposal,
    output: { accepted: false, feedback: "Aumenta la dificultad" },
    state: "output-available",
    toolCallId: "brief-2",
  };
  const messages = [assistant([proposal, { type: "step-start" }, resolved])];
  assert.equal(getDraftStep(messages).type, "interrupted");
  assert.equal(state(messages).displayBrief, resolved);
});
