import assert from "node:assert/strict";
import { test } from "node:test";
import { Snapshot } from "@vercel/sandbox";
import { setupSandbox } from "@/tests/support/integration/sandbox";

const INVALID_NAMESPACE = /SANDBOX_NAMESPACE/;

const sandboxFixture = setupSandbox();

test("foreign previews are recreated, current previews are reusable", async () => {
  const { database, sandboxes, calls } = sandboxFixture();
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  const start = calls.length;
  await sandboxes.getGenerationPreviewSandbox({
    checkpointBlobKey: "generations/test.zip",
    exercise,
    generationId: 1,
    sandboxName: "production-exercise-preview-1-1234abcd",
  });
  assert.deepEqual(
    calls.slice(start).map((call) => call.method),
    ["create"]
  );
  const createdName = calls.at(-1)?.name;
  assert.ok(createdName);
  assert.equal(calls.at(-1)?.tags?.namespace, "local-test");
  await sandboxes.getGenerationPreviewSandbox({
    checkpointBlobKey: "generations/test.zip",
    exercise,
    generationId: 1,
    sandboxName: createdName,
  });
  assert.equal(calls.at(-1)?.method, "get");
  assert.equal(calls.at(-1)?.name, createdName);
});

test("a failed base snapshot lookup preserves its cause and does not create a sandbox", async (t) => {
  const { database, sandboxes, calls } = sandboxFixture();
  const cause = new Error("Synthetic snapshot listing failure");
  t.mock.method(Snapshot, "list", () => Promise.reject(cause));
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  const callCount = calls.length;

  await assert.rejects(
    sandboxes.getGenerationPreviewSandbox({
      checkpointBlobKey: "generations/test.zip",
      exercise,
      generationId: 1,
      sandboxName: null,
    }),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      error.code === "exercise.SNAPSHOT_LOOKUP_FAILED" &&
      error.cause === cause
  );
  assert.equal(calls.length, callCount);
});

test("a review starts a fresh preview for the checkpoint on its public Sandbox URL", async () => {
  const { database, sandboxes, calls, commands } = sandboxFixture();
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  const start = calls.length;
  const { sandbox, url } = await sandboxes.createReviewPreviewSandbox({
    checkpointBlobKey: "generations/test.zip",
    exercise,
    generationId: 1,
    reviewId: crypto.randomUUID(),
    signal: AbortSignal.timeout(5000),
  });
  assert.deepEqual(
    calls.slice(start).map(({ method }) => method),
    ["create"]
  );
  assert.equal(calls.at(-1)?.name, sandbox.name);
  assert.deepEqual(calls.at(-1)?.ports, [3000]);
  assert.equal(calls.at(-1)?.tags?.purpose, "exercise-review-preview");
  assert.equal(url.href, "https://preview.example.invalid/exercises/test");
  assert.deepEqual(commands.at(-1)?.args, [
    "run",
    "dev",
    "--hostname",
    "0.0.0.0",
    "--port",
    "3000",
  ]);
});

test("missing namespace fails before workspace database writes and preview SDK calls", async (t) => {
  const { database, repository, sandboxes, configModule, calls } =
    sandboxFixture();
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: undefined,
  });
  const count = calls.length;
  await assert.rejects(
    repository.claimExerciseWorkspace(1, "author", "Missing namespace"),
    INVALID_NAMESPACE
  );
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  await assert.rejects(
    sandboxes.getGenerationPreviewSandbox({
      checkpointBlobKey: "generations/test.zip",
      exercise,
      generationId: 1,
      sandboxName: null,
    }),
    INVALID_NAMESPACE
  );
  assert.equal(calls.length, count);
  assert.equal((await database.query.exerciseWorkspaces.findMany()).length, 0);
});
