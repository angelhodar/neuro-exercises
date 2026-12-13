import assert from "node:assert/strict";
import { test } from "node:test";

import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("a preview cannot be opened by a stranger or use another exercise's saved version", async () => {
  const { setRequestCookie, database, ownerCookie, memberCookie, ownerId } =
    authFixture();

  const { initializeExercisePreview } = await import("@/app/actions/sandbox");
  const { saveGenerationPreview } = await import("@/lib/exercises/generations");
  const [first, second] = await database
    .insert(schema.exercises)
    .values([
      {
        creatorId: ownerId,
        displayName: "First preview",
        slug: "first-preview",
      },
      {
        creatorId: ownerId,
        displayName: "Second preview",
        slug: "second-preview",
      },
    ])
    .returning();
  const [generation] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      codeBlobKey: "generations/not-used.zip",
      exerciseId: second.id,
      prompt: "Preview fixture",
      status: "COMPLETED",
      userId: ownerId,
    })
    .returning();
  const previewName = `auth-integration-exercise-preview-${generation.id}-12345678`;
  setRequestCookie(memberCookie);
  assert.equal(await saveGenerationPreview(generation.id, previewName), null);
  const foreign = await initializeExercisePreview(second.id, generation.id);
  assert.equal(foreign.ok, false);
  assert.equal(foreign.error.code, "auth.FORBIDDEN");
  setRequestCookie(ownerCookie);
  const wrongCheckpoint = await initializeExercisePreview(
    first.id,
    generation.id
  );
  assert.equal(wrongCheckpoint.ok, false);
  assert.equal(wrongCheckpoint.error.code, "exercise.CHECKPOINT_NOT_FOUND");
  assert.equal(
    await saveGenerationPreview(generation.id, `foreign-${previewName}`),
    null
  );
  const saved = await saveGenerationPreview(generation.id, previewName);
  assert.deepEqual(saved, {
    ...generation,
    sandboxId: previewName,
    updatedAt: saved?.updatedAt,
  });
});
