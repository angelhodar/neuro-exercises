import { and, eq } from "drizzle-orm";
import { getReviewScreenshot } from "@/lib/ai/agents/reviewer/evidence";
import { reviewArtifactId } from "@/lib/ai/agents/reviewer/report";
import { getAuthorizedReviewCheckpoint } from "@/lib/ai/agents/reviewer/repository";
import { db } from "@/lib/db";
import { exerciseFunctionalReviews } from "@/lib/db/schema";
import { reviewErrors } from "@/lib/errors/catalog";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { errorResponse, withAppRoute } from "@/lib/logs/request";

const privateHeaders = { "Cache-Control": "private, no-store" };

async function getArtifact(
  request: Request,
  {
    params,
  }: {
    params: Promise<{
      artifactId: string;
      generationId: string;
      runId: string;
    }>;
  }
) {
  const { artifactId, generationId, runId } = await params;
  if (
    !reviewArtifactId.safeParse(runId).success ||
    !reviewArtifactId.safeParse(artifactId).success
  ) {
    return errorResponse(reviewErrors.NOT_FOUND());
  }
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return errorResponse(reviewErrors.NOT_FOUND());
  }
  getRequestLogger().set({ generationId: checkpoint.generationId });
  const run = await db.query.exerciseFunctionalReviews.findFirst({
    columns: { artifacts: true },
    where: and(
      eq(exerciseFunctionalReviews.id, runId),
      eq(exerciseFunctionalReviews.generationId, checkpoint.generationId),
      eq(
        exerciseFunctionalReviews.checkpointBlobKey,
        checkpoint.checkpointBlobKey
      ),
      eq(exerciseFunctionalReviews.status, "completed")
    ),
  });
  const path = run?.artifacts?.[artifactId];
  if (!path) {
    return errorResponse(reviewErrors.NOT_FOUND());
  }
  try {
    const stream = await getReviewScreenshot(path);
    if (!stream) {
      return errorResponse(reviewErrors.NOT_FOUND());
    }
    return new Response(stream, {
      headers: {
        ...privateHeaders,
        "Content-Type": "image/png",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return errorResponse(reviewErrors.ARTIFACT_UNAVAILABLE());
  }
}

export const GET = withAppRoute("review.artifact", getArtifact);
