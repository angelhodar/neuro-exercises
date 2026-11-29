import { and, eq } from "drizzle-orm";
import { getReviewScreenshot } from "@/lib/ai/functional-review/evidence";
import { reviewArtifactId } from "@/lib/ai/functional-review/report";
import { getAuthorizedReviewCheckpoint } from "@/lib/ai/functional-review/repository";
import { db } from "@/lib/db";
import { exerciseFunctionalReviews } from "@/lib/db/schema";

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(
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
    return new Response(null, { headers: privateHeaders, status: 404 });
  }
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return new Response(null, { headers: privateHeaders, status: 404 });
  }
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
    return new Response(null, { headers: privateHeaders, status: 404 });
  }
  try {
    const stream = await getReviewScreenshot(path);
    if (!stream) {
      return new Response(null, { headers: privateHeaders, status: 404 });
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
    return new Response(null, { headers: privateHeaders, status: 503 });
  }
}
