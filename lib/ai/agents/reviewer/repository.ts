import "server-only";

import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import type { RequestLogger } from "evlog";
import type { ReviewRunView } from "@/lib/ai/agents/reviewer/report";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { getAuthSession } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import {
  exerciseChatGeneration,
  exerciseFunctionalReviews,
  exercises,
} from "@/lib/db/schema";

export const reviewTimeoutMs = 270_000;
const STALE_REVIEW_MS = 300_000;

export async function getAuthorizedReviewCheckpoint(
  generationId: string,
  headers: Headers,
  log: RequestLogger
) {
  const id = Number(generationId);
  if (!(Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647)) {
    return null;
  }
  const session = await getAuthSession(headers, log);
  if (!session) {
    return null;
  }
  const [row] = await db
    .select({
      checkpointBlobKey: exerciseChatGeneration.codeBlobKey,
      exercise: exercises,
    })
    .from(exerciseChatGeneration)
    .innerJoin(exercises, eq(exercises.id, exerciseChatGeneration.exerciseId))
    .where(
      and(
        eq(exerciseChatGeneration.id, id),
        eq(exerciseChatGeneration.status, "COMPLETED"),
        isNotNull(exerciseChatGeneration.codeBlobKey)
      )
    );
  if (!row?.checkpointBlobKey || !canEditExercise(row.exercise, session.user)) {
    return null;
  }
  return {
    generationId: id,
    exercise: row.exercise,
    checkpointBlobKey: row.checkpointBlobKey,
  };
}

export async function getLatestReview(checkpoint: {
  generationId: number;
  checkpointBlobKey: string;
}) {
  return await db.query.exerciseFunctionalReviews.findFirst({
    orderBy: desc(exerciseFunctionalReviews.startedAt),
    where: and(
      eq(exerciseFunctionalReviews.generationId, checkpoint.generationId),
      eq(
        exerciseFunctionalReviews.checkpointBlobKey,
        checkpoint.checkpointBlobKey
      )
    ),
  });
}

export async function startReview(checkpoint: {
  generationId: number;
  checkpointBlobKey: string;
}) {
  const now = new Date();
  await db
    .update(exerciseFunctionalReviews)
    .set({ finishedAt: now, status: "failed" })
    .where(
      and(
        eq(exerciseFunctionalReviews.generationId, checkpoint.generationId),
        eq(exerciseFunctionalReviews.status, "running"),
        lt(
          exerciseFunctionalReviews.startedAt,
          new Date(now.getTime() - STALE_REVIEW_MS)
        )
      )
    );

  const [run] = await db
    .insert(exerciseFunctionalReviews)
    .values({
      checkpointBlobKey: checkpoint.checkpointBlobKey,
      generationId: checkpoint.generationId,
      id: crypto.randomUUID(),
      status: "running",
    })
    .onConflictDoNothing()
    .returning();
  return run;
}

export function reviewRunView(
  run: typeof exerciseFunctionalReviews.$inferSelect
): ReviewRunView {
  const interrupted =
    run.status === "running" &&
    Date.now() - run.startedAt.getTime() >= STALE_REVIEW_MS;
  const finishedAt = interrupted
    ? new Date(run.startedAt.getTime() + STALE_REVIEW_MS)
    : run.finishedAt;
  return {
    finishedAt: finishedAt?.toISOString() ?? null,
    generationId: run.generationId,
    id: run.id,
    report: run.report,
    startedAt: run.startedAt.toISOString(),
    status: interrupted ? "failed" : run.status,
  };
}
