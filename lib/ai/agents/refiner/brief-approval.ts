import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";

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

export function getBriefApproval(messages: ExerciseRefinementMessage[]) {
  const latestBrief = getLatestBriefInMessage(messages.at(-1));
  const hasPendingQuestion = messages.some(
    (message) =>
      message.role === "assistant" &&
      message.parts.some(
        (part) =>
          part.type === "tool-askUserQuestion" &&
          (part.state === "input-available" || part.state === "input-streaming")
      )
  );
  return {
    approvableBrief:
      !hasPendingQuestion && latestBrief?.state === "input-available"
        ? latestBrief
        : undefined,
    hasPendingQuestion,
  };
}
