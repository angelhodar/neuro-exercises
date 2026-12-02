import { APPROVED_BRIEF_HEADING } from "@/lib/ai/agents/common/exercise-brief";
import type { ExerciseChatGeneration } from "@/lib/db/schema";

type ReviewGeneration = Pick<
  ExerciseChatGeneration,
  "id" | "prompt" | "status" | "codeBlobKey"
>;

export function getReviewSpecification(
  generations: ReviewGeneration[],
  checkpointId: number
) {
  const [first, ...revisions] = generations.toSorted((a, b) => a.id - b.id);
  if (!first?.prompt.startsWith(`${APPROVED_BRIEF_HEADING}\n\n`)) {
    return null;
  }
  return JSON.stringify({
    approvedBrief: first.prompt,
    approvedChanges: revisions
      .filter(
        (revision) =>
          revision.id <= checkpointId &&
          revision.status === "COMPLETED" &&
          revision.codeBlobKey &&
          revision.prompt !== first.prompt
      )
      .map((revision) => revision.prompt),
  });
}
