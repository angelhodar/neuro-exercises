import { and, eq } from "drizzle-orm";
import type { RequestLogger } from "evlog";
import { after } from "next/server";
import { runCheckpointReview } from "@/lib/ai/agents/reviewer/agent";
import {
  getReviewBlobCredentials,
  removeReviewScreenshots,
  uploadReviewScreenshots,
} from "@/lib/ai/agents/reviewer/evidence";
import { getReviewCredential } from "@/lib/ai/agents/reviewer/pi-runtime";
import {
  getAuthorizedReviewCheckpoint,
  getLatestReview,
  reviewRunView,
  reviewTimeoutMs,
  startReview,
} from "@/lib/ai/agents/reviewer/repository";
import { getReviewSpecification } from "@/lib/ai/agents/reviewer/specification";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import {
  exerciseChatGeneration,
  exerciseFunctionalReviews,
} from "@/lib/db/schema";
import { reviewErrors } from "@/lib/errors/catalog";
import {
  appFailure,
  errorResponse,
  recordFailure,
  useLogger,
  withAppRoute,
} from "@/lib/logs/evlog";
import { getSandboxNamespace } from "@/lib/sandbox/identity";

export const maxDuration = 300;

interface Context {
  params: Promise<{ generationId: string }>;
}

const privateHeaders = { "Cache-Control": "private, no-store" };
const route = "/api/functional-reviews/[generationId]";

async function getReview(
  request: Request,
  log: RequestLogger,
  { params }: Context
) {
  const { generationId } = await params;
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return errorResponse(log, reviewErrors.NOT_FOUND());
  }
  log.set({ generationId: checkpoint.generationId });
  const latest = await getLatestReview(checkpoint);
  return Response.json(latest ? reviewRunView(latest) : null, {
    headers: privateHeaders,
  });
}

async function requestReview(
  request: Request,
  log: RequestLogger,
  { params }: Context
) {
  if (request.headers.get("content-type") !== "application/json") {
    return errorResponse(log, reviewErrors.INVALID_REQUEST());
  }
  const { generationId } = await params;
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return errorResponse(log, reviewErrors.NOT_FOUND());
  }
  log.set({ generationId: checkpoint.generationId, stage: "configuration" });
  const browserSnapshot = config.AGENT_BROWSER_SNAPSHOT_ID;
  if (!browserSnapshot) {
    return errorResponse(log, reviewErrors.NOT_CONFIGURED());
  }
  const generations = await db
    .select({
      codeBlobKey: exerciseChatGeneration.codeBlobKey,
      id: exerciseChatGeneration.id,
      prompt: exerciseChatGeneration.prompt,
      status: exerciseChatGeneration.status,
    })
    .from(exerciseChatGeneration)
    .where(eq(exerciseChatGeneration.exerciseId, checkpoint.exercise.id));
  const brief = getReviewSpecification(generations, checkpoint.generationId);
  if (!brief) {
    return errorResponse(log, reviewErrors.MISSING_BRIEF());
  }

  let reviewConfig;
  try {
    const namespace = getSandboxNamespace();
    const [blob, credential] = await Promise.all([
      getReviewBlobCredentials(),
      getReviewCredential(),
    ]);
    reviewConfig = { blob, credential, namespace };
  } catch {
    return errorResponse(log, reviewErrors.NOT_CONFIGURED());
  }
  const { blob, credential, namespace } = reviewConfig;
  if (!blob) {
    return errorResponse(log, reviewErrors.NOT_CONFIGURED());
  }
  const storage = blob;
  log.set({ stage: "start_review" });
  const run = await startReview(checkpoint);
  if (!run) {
    return errorResponse(log, reviewErrors.BUSY());
  }
  log.set({ outcome: "accepted", reviewId: run.id });

  const executeReview = async (reviewLog: RequestLogger) => {
    reviewLog.set({
      generationId: checkpoint.generationId,
      reviewId: run.id,
      source: "after",
      stage: "browser",
    });
    const signal = AbortSignal.timeout(reviewTimeoutMs);
    const pending = and(
      eq(exerciseFunctionalReviews.id, run.id),
      eq(exerciseFunctionalReviews.status, "running")
    );
    let storedPaths: string[] = [];
    try {
      const { report, screenshots } = await runCheckpointReview({
        ...checkpoint,
        brief,
        browserSnapshot,
        credential,
        reviewId: run.id,
        signal,
      });
      reviewLog.set({ stage: "evidence" });
      const artifacts = await uploadReviewScreenshots(
        screenshots,
        `functional-reviews/${namespace}/${run.id}`,
        storage,
        signal
      );
      storedPaths = Object.values(artifacts);
      reviewLog.set({
        evidenceCount: storedPaths.length,
        stage: "persist_report",
      });
      const [saved] = await db
        .update(exerciseFunctionalReviews)
        .set({ artifacts, finishedAt: new Date(), report, status: "completed" })
        .where(pending)
        .returning({ id: exerciseFunctionalReviews.id });
      if (!saved) {
        await removeReviewScreenshots(storedPaths, storage);
        reviewLog.set({ outcome: "superseded" });
      }
    } catch (error) {
      recordFailure(appFailure(error, reviewErrors.FAILED), reviewLog);
      if (signal.aborted) {
        reviewLog.set({ outcome: "timed_out" });
      }
      try {
        const [failed] = await db
          .update(exerciseFunctionalReviews)
          .set({ finishedAt: new Date(), status: "failed" })
          .where(pending)
          .returning({ id: exerciseFunctionalReviews.id });
        if (failed) {
          await removeReviewScreenshots(storedPaths, storage);
        }
      } catch {
        reviewLog.set({ recoveryFailed: true });
      }
    }
  };

  after(async () => {
    await (log.fork
      ? log.fork("review.run", () => executeReview(useLogger()))
      : executeReview(log));
  });

  return Response.json(reviewRunView(run), {
    headers: privateHeaders,
    status: 202,
  });
}

export const GET = withAppRoute(route, "review.get", getReview);
export const POST = withAppRoute(route, "review.start", requestReview);
