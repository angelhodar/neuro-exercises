import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getRefinementState,
  getRequirementsStatus,
} from "@/app/dashboard/exercises/create/refinement-view-state";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { getBriefApproval } from "@/lib/ai/agents/refiner/brief-approval";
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

test("requirements status preserves priority and has no warning for ready briefs", () => {
  const ready = {
    busy: false,
    canUseBrief: true,
    creating: false,
    hasPendingQuestion: false,
  };
  assert.equal(getRequirementsStatus(ready), undefined);
  assert.equal(
    getRequirementsStatus({ ...ready, canUseBrief: false }),
    "Reintenta la revisión para completar la propuesta."
  );
  assert.equal(
    getRequirementsStatus({ ...ready, hasPendingQuestion: true }),
    "Responde a las preguntas pendientes antes de crear el ejercicio."
  );
  assert.equal(
    getRequirementsStatus({ ...ready, busy: true, hasPendingQuestion: true }),
    "Actualizando los requisitos..."
  );
  assert.equal(
    getRequirementsStatus({ ...ready, busy: true, creating: true }),
    "Creando el ejercicio con esta especificación."
  );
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
  assert.equal(state(messages).approvableBrief, proposal);
  assert.equal(state(messages).canUseBrief, true);
});

test("a brief is actionable only when no sibling question is pending", () => {
  const pending = state([assistant([question, proposal])]);
  assert.equal(pending.displayBrief, proposal);
  assert.equal(pending.hasPendingQuestion, true);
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
  assert.equal(clarifying.hasPendingQuestion, true);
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
  assert.equal(result.approvableBrief, undefined);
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
  assert.equal(result.approvableBrief, undefined);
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
  assert.equal(getBriefApproval(messages).approvableBrief, undefined);
  assert.equal(state(messages).displayBrief, resolved);
});
