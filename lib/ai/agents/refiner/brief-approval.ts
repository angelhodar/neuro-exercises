import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";

type Part = ExerciseRefinementMessage["parts"][number];
export type AskQuestionPart = Extract<Part, { type: "tool-askUserQuestion" }>;

export type ProposeBriefPart = Extract<
  ExerciseRefinementMessage["parts"][number],
  { type: "tool-proposeExerciseBrief" }
>;
type CompleteBriefPart = Extract<
  ProposeBriefPart,
  { state: "input-available" | "output-available" }
>;

export function getLatestBriefInMessage(message?: ExerciseRefinementMessage) {
  if (message?.role !== "assistant") {
    return;
  }
  return message.parts.findLast(
    (part): part is CompleteBriefPart =>
      part.type === "tool-proposeExerciseBrief" &&
      (part.state === "input-available" || part.state === "output-available")
  );
}

// The provider can append several steps to one assistant message. Only the
// current step can propose a brief, but earlier questions still need answers.
export function getDraftStep(messages: ExerciseRefinementMessage[]) {
  for (const message of messages) {
    if (message.role !== "assistant") {
      continue;
    }
    for (const part of message.parts) {
      if (
        part.type === "tool-askUserQuestion" &&
        part.state === "input-available"
      ) {
        return { type: "question", question: part } as const;
      }
    }
  }
  const last = messages.at(-1);
  if (last?.role === "assistant") {
    const start = last.parts.findLastIndex(
      (part) => part.type === "step-start"
    );
    const brief = getLatestBriefInMessage({
      ...last,
      parts: last.parts.slice(start + 1),
    });
    if (brief?.state === "input-available") {
      return { type: "proposal", brief } as const;
    }
  }
  return { type: "interrupted" } as const;
}

// Both the optimistic UI and the server apply the same transition. The server
// always starts from its own saved conversation, never a browser transcript.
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
