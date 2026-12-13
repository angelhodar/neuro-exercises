import assert from "node:assert/strict";
import { test } from "node:test";

import { eq } from "drizzle-orm";
import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { replaceModule } from "@/tests/support/integration/replace-module";

const authFixture = setupAuth();

test("functional review emits a correlated failure after the HTTP response", async (t) => {
  const { deferAfter, database, ownerCookie, ownerId } = authFixture();

  const { APPROVED_BRIEF_HEADING } =
    await import("@/lib/ai/agents/common/exercise-brief");
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Synthetic review",
      slug: "synthetic-review",
    })
    .returning();
  const [generation] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      codeBlobKey: "synthetic/checkpoint.zip",
      exerciseId: exercise.id,
      prompt: `${APPROVED_BRIEF_HEADING}\n\nPrivate synthetic review brief`,
      status: "COMPLETED",
      userId: ownerId,
    })
    .returning();

  replaceModule(t, "./lib/ai/agents/reviewer/agent.ts", {
    runCheckpointReview: () =>
      Promise.reject(
        Object.assign(new Error("Private provider failure"), {
          response: new Response("Private upstream body", { status: 503 }),
        })
      ),
  });
  replaceModule(t, "./lib/ai/agents/reviewer/evidence.ts", {
    getReviewBlobCredentials: () =>
      Promise.resolve({
        oidcToken: "fixture-token",
        storeId: "store_fixture",
      }),
    removeReviewScreenshots: () => Promise.resolve(),
  });

  const { POST } =
    await import("@/app/api/functional-reviews/[generationId]/route");
  const events: WideEvent[] = [];
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (
        event.operation === "review.start" ||
        event.operation === "review.run"
      ) {
        events.push(event);
      }
    })
  );
  const callbacks = deferAfter(t);
  const response = await POST(
    new Request(
      `http://localhost:3000/api/functional-reviews/${generation.id}`,
      {
        headers: { "content-type": "application/json", cookie: ownerCookie },
        method: "POST",
      }
    ),
    { params: Promise.resolve({ generationId: String(generation.id) }) }
  );
  assert.equal(response.status, 202);
  assert.equal(events.length, 1);
  assert.equal(events[0].outcome, "accepted");
  const [afterResponse] = callbacks;
  assert.ok(afterResponse);
  await afterResponse();

  assert.equal(events.length, 2);
  const [parent, child] = events;
  assert.equal(child._parentRequestId, parent.requestId);
  assert.equal(child.reviewId, parent.reviewId);
  assert.equal(child.stage, "browser");
  assert.equal(child.outcome, "failed");
  assert.deepEqual(child.errorCause, { status: 503, type: "upstream_http" });
  assert.match(JSON.stringify(child.error), /at .+:\d+:\d+/u);
  assert.doesNotMatch(
    JSON.stringify(events),
    /Private provider failure|Private upstream body|Private synthetic review brief|fixture-token/u
  );
  const persisted = await database.query.exerciseFunctionalReviews.findFirst({
    where: eq(schema.exerciseFunctionalReviews.generationId, generation.id),
  });
  assert.equal(persisted?.status, "failed");
});
