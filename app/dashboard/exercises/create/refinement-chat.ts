import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { ProposeBriefPart } from "@/lib/ai/agents/refiner/brief-approval";

type RefinementPart = ExerciseRefinementMessage["parts"][number];
export type AskQuestionPart = Extract<
  RefinementPart,
  { type: "tool-askUserQuestion" }
>;
export type RefinementTextPart = Extract<RefinementPart, { type: "text" }>;

export function getLatestStepStartIndex(parts: RefinementPart[]) {
  return parts.findLastIndex((part) => part.type === "step-start");
}

function isRefinementToolPart(
  part: RefinementPart
): part is AskQuestionPart | ProposeBriefPart {
  return (
    part.type === "tool-askUserQuestion" ||
    part.type === "tool-proposeExerciseBrief"
  );
}

export function shouldContinueRefinement({
  messages,
}: {
  messages: ExerciseRefinementMessage[];
}) {
  const lastMessage = messages.at(-1);
  if (lastMessage?.role !== "assistant") {
    return false;
  }
  if (!lastAssistantMessageIsCompleteWithToolCalls({ messages })) {
    return false;
  }
  const latestStepStart = getLatestStepStartIndex(lastMessage.parts);
  const latestToolParts = lastMessage.parts
    .slice(latestStepStart + 1)
    .filter(isRefinementToolPart);
  return (
    latestToolParts.length > 0 &&
    latestToolParts.every(
      (part) =>
        part.state === "output-error" ||
        (part.state === "output-available" &&
          (part.type === "tool-askUserQuestion" || !part.output.accepted))
    )
  );
}

export function withoutUnfinishedStep(messages: ExerciseRefinementMessage[]) {
  const lastMessage = messages.at(-1);
  if (lastMessage?.role !== "assistant") {
    return messages;
  }
  const latestStepStart = getLatestStepStartIndex(lastMessage.parts);
  const hasUnfinishedTool = lastMessage.parts
    .slice(latestStepStart + 1)
    .some(
      (part) =>
        isRefinementToolPart(part) &&
        (part.state === "input-available" || part.state === "input-streaming")
    );
  if (!hasUnfinishedTool) {
    return messages;
  }
  if (latestStepStart === -1) {
    return messages.slice(0, -1);
  }
  return [
    ...messages.slice(0, -1),
    {
      ...lastMessage,
      parts: lastMessage.parts.slice(0, latestStepStart),
    },
  ];
}
