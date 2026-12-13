import assert from "node:assert/strict";
import { test } from "node:test";
import { APIError, Sandbox } from "@vercel/sandbox";
import * as schema from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import {
  setupSandbox,
  completed,
  failed,
} from "@/tests/support/integration/sandbox";

const sandboxFixture = setupSandbox();

test("only one competing generation can claim and release a workspace", async () => {
  const { database, repository } = sandboxFixture();
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: "author",
      displayName: "Competing generations",
      id: 2,
      slug: "competing-generations",
    })
    .returning();
  const [pending] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      exerciseId: exercise.id,
      prompt: "First",
      status: "PENDING",
      userId: "author",
    })
    .returning();
  const first = await repository.claimExerciseWorkspace(
    exercise.id,
    "author",
    "Start"
  );
  assert.equal(first.generationId, pending.id);
  assert.equal(first.checkpointBlobKey, null);
  await repository.releaseExerciseWorkspace(
    exercise.id,
    first.generationId,
    completed
  );
  const claims = await Promise.allSettled([
    repository.claimExerciseWorkspace(exercise.id, "author", "First edit"),
    repository.claimExerciseWorkspace(exercise.id, "author", "Second edit"),
  ]);
  const winner = claims.find((claim) => claim.status === "fulfilled");
  const loser = claims.find((claim) => claim.status === "rejected");
  assert.ok(winner);
  assert.ok(loser);
  assert.ok(exerciseErrors.GENERATION_BUSY.is(loser.reason));
  const history = await database.query.exerciseChatGeneration.findMany({
    where: (table, { eq }) => eq(table.exerciseId, exercise.id),
  });
  assert.equal(history.length, 2);
  assert.ok(
    await repository.releaseExerciseWorkspace(
      exercise.id,
      winner.value.generationId,
      completed
    )
  );
});

test("an expired writer cannot publish over its replacement, even on the first attempt", async (t) => {
  const { database, postgres, repository, sandboxes, writes } =
    sandboxFixture();
  await postgres.exec(`
    INSERT INTO exercises (id, slug, display_name, creator_id) VALUES (3, 'expired', 'Expired', 'author');
    INSERT INTO exercise_chat_generation (exercise_id, user_id, prompt, status) VALUES (3, 'author', 'Brief', 'PENDING');
  `);
  const stale = await repository.claimExerciseWorkspace(3, "author", "Start");
  await postgres.exec(
    "UPDATE exercise_workspaces SET lock_expires_at = now() - interval '1 minute' WHERE exercise_id = 3"
  );
  assert.equal(
    await repository.refreshExerciseWorkspaceLock(3, stale.generationId),
    null
  );
  const retry = await repository.claimExerciseWorkspace(3, "author", "Retry");
  assert.notEqual(stale.generationId, retry.generationId);
  assert.equal(retry.recover, true);
  assert.equal(retry.checkpointBlobKey, null);
  t.mock.method(Sandbox, "get", () =>
    Promise.reject(new APIError(new Response(null, { status: 404 })))
  );
  const writeCount = writes.length;
  const { mode } = await sandboxes.getExerciseWorkspaceSandbox(
    retry,
    "expired"
  );
  assert.equal(mode, "recovered");
  assert.equal(writes.length, writeCount);
  assert.equal(
    await repository.releaseExerciseWorkspace(3, stale.generationId, completed),
    null
  );
  assert.ok(
    await repository.releaseExerciseWorkspace(3, retry.generationId, failed)
  );
  const history = await database.query.exerciseChatGeneration.findMany({
    where: (table, { eq }) => eq(table.exerciseId, 3),
  });
  assert.ok(
    history.every((item) => item.status === "ERROR" && !item.codeBlobKey)
  );
});

test("a failed checkpoint write rolls back the session and lock release", async () => {
  const { database, repository } = sandboxFixture();
  const edit = await repository.claimExerciseWorkspace(1, "author", "Edit");
  await assert.rejects(
    repository.releaseExerciseWorkspace(1, edit.generationId, {
      ...completed,
      codeBlobKey: "x".repeat(501),
    })
  );
  const workspace = await database.query.exerciseWorkspaces.findFirst({
    where: (table, { eq }) => eq(table.exerciseId, 1),
  });
  assert.equal(workspace?.activeGenerationId, edit.generationId);
  assert.deepEqual(workspace?.harnessResumeState, edit.harnessResumeState);
  assert.ok(
    await repository.releaseExerciseWorkspace(1, edit.generationId, failed)
  );
});
