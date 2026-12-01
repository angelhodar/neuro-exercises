import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import {
  getReviewBlobCredentials,
  removeReviewScreenshots,
  uploadReviewScreenshots,
} from "@/lib/ai/functional-review/evidence";
import { getReviewCredential } from "@/lib/ai/functional-review/pi-runtime";
import {
  getAuthorizedReviewCheckpoint,
  getLatestReview,
  reviewRunView,
  reviewTimeoutMs,
  startReview,
} from "@/lib/ai/functional-review/repository";
import { runCheckpointReview } from "@/lib/ai/functional-review/run-review";
import { getReviewSpecification } from "@/lib/ai/functional-review/specification";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import {
  exerciseChatGeneration,
  exerciseFunctionalReviews,
} from "@/lib/db/schema";
import { getSandboxNamespace } from "@/lib/sandbox/identity";

export const maxDuration = 300;

interface Context {
  params: Promise<{ generationId: string }>;
}

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, { params }: Context) {
  const { generationId } = await params;
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return new Response(null, { headers: privateHeaders, status: 404 });
  }
  const latest = await getLatestReview(checkpoint);
  return Response.json(latest ? reviewRunView(latest) : null, {
    headers: privateHeaders,
  });
}

export async function POST(request: Request, { params }: Context) {
  if (request.headers.get("content-type") !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const { generationId } = await params;
  const checkpoint = await getAuthorizedReviewCheckpoint(
    generationId,
    request.headers
  );
  if (!checkpoint) {
    return new Response(null, { headers: privateHeaders, status: 404 });
  }
  const browserSnapshot = config.AGENT_BROWSER_SNAPSHOT_ID;
  if (!browserSnapshot) {
    return new Response("La revisión funcional no está configurada.", {
      status: 503,
    });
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
    return new Response("Esta versión no tiene un brief acordado.", {
      status: 422,
    });
  }

  let reviewConfig;
  try {
    const namespace = getSandboxNamespace();
    const [blob, credential] = await Promise.all([
      getReviewBlobCredentials(),
      getReviewCredential(),
    ]);
    if (!blob) {
      throw new Error("Missing evidence storage");
    }
    reviewConfig = { blob, credential, namespace };
  } catch {
    return new Response("La revisión funcional no está configurada.", {
      status: 503,
    });
  }
  const { blob, credential, namespace } = reviewConfig;
  const run = await startReview(checkpoint);
  if (!run) {
    return new Response("Ya hay una revisión en curso para esta versión.", {
      status: 409,
    });
  }

  after(async () => {
    const signal = AbortSignal.timeout(reviewTimeoutMs);
    const pending = and(
      eq(exerciseFunctionalReviews.id, run.id),
      eq(exerciseFunctionalReviews.status, "running")
    );
    let storedPaths: string[] = [];
    let stage = "browser";
    try {
      const { report, screenshots } = await runCheckpointReview({
        ...checkpoint,
        brief,
        browserSnapshot,
        credential,
        reviewId: run.id,
        signal,
      });
      stage = "evidence";
      const artifacts = await uploadReviewScreenshots(
        screenshots,
        `functional-reviews/${namespace}/${run.id}`,
        blob,
        signal
      );
      storedPaths = Object.values(artifacts);
      stage = "report";
      const [saved] = await db
        .update(exerciseFunctionalReviews)
        .set({ artifacts, finishedAt: new Date(), report, status: "completed" })
        .where(pending)
        .returning({ id: exerciseFunctionalReviews.id });
      if (!saved) {
        await removeReviewScreenshots(storedPaths, blob);
      }
    } catch {
      console.error("Functional review run failed", { stage });
      try {
        const [failed] = await db
          .update(exerciseFunctionalReviews)
          .set({ finishedAt: new Date(), status: "failed" })
          .where(pending)
          .returning({ id: exerciseFunctionalReviews.id });
        if (failed) {
          await removeReviewScreenshots(storedPaths, blob);
        }
      } catch {
        console.error("Could not record the functional review failure");
      }
    }
  });

  return Response.json(reviewRunView(run), {
    headers: privateHeaders,
    status: 202,
  });
}
