import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";

type Part = ExerciseRefinementMessage["parts"][number];
type AskQuestionPart = Extract<
  Part,
  { type: "tool-askUserQuestion"; state: "input-available" }
>;
type CompleteBriefPart = Extract<
  Part,
  {
    type: "tool-proposeExerciseBrief";
    state: "input-available" | "output-available";
  }
>;

// The provider can append several steps to one assistant message. Only the
// current step can propose a brief, but earlier questions still need answers.
export function getDraftStep(messages: ExerciseRefinementMessage[]) {
  let question: AskQuestionPart | undefined;
  let displayBrief: CompleteBriefPart | undefined;
  let current: CompleteBriefPart | undefined;
  for (const message of messages) {
    current = undefined;
    if (message.role !== "assistant") {
      continue;
    }
    for (const part of message.parts) {
      if (part.type === "step-start") {
        current = undefined;
      } else if (
        part.type === "tool-askUserQuestion" &&
        part.state === "input-available"
      ) {
        question ??= part;
      } else if (
        part.type === "tool-proposeExerciseBrief" &&
        (part.state === "input-available" || part.state === "output-available")
      ) {
        displayBrief = part;
        current = part;
      }
    }
  }
  if (question) {
    return { type: "question", question, displayBrief } as const;
  }
  if (current?.state === "input-available") {
    return { type: "proposal", brief: current, displayBrief: current } as const;
  }
  return { type: "interrupted", displayBrief } as const;
}

// Only server-owned history can be changed, one pending tool call at a time.
export function applyRefinementAction(
  messages: ExerciseRefinementMessage[],
  action: RefinementAction
): ExerciseRefinementMessage[] | undefined {
  const step = getDraftStep(messages);
  if (action.type === "answer" && step.type === "question") {
    const { selected, freeText } = action.answer;
    const { multiSelect, options } = step.question.input;
    if (
      step.question.toolCallId !== action.toolCallId ||
      (!selected.length && !freeText) ||
      (!multiSelect && selected.length > 1) ||
      new Set(selected).size !== selected.length ||
      selected.some(
        (label) => !options?.some((option) => option.label === label)
      )
    ) {
      return;
    }
  } else if (
    !(action.type === "revise" && step.type === "proposal") &&
    !(action.type === "continue" && step.type === "interrupted")
  ) {
    return;
  }
  return messages.map((message) => ({
    ...message,
    parts: message.parts.map((part): Part => {
      if (
        action.type === "answer" &&
        step.type === "question" &&
        part === step.question
      ) {
        return { ...part, state: "output-available", output: action.answer };
      }
      if (
        action.type === "revise" &&
        step.type === "proposal" &&
        part === step.brief
      ) {
        return {
          ...part,
          state: "output-available",
          output: { accepted: false, feedback: action.feedback },
        };
      }
      // Resolve superseded calls before sending history back to the model.
      // They aren't author feedback and must not appear as such in the chat.
      if (
        part.type === "tool-proposeExerciseBrief" &&
        part.state === "input-available"
      ) {
        return {
          ...part,
          state: "output-error",
          errorText:
            "Propuesta obsoleta. Reformula con los últimos requisitos.",
        };
      }
      return part;
    }),
  }));
}
