import assert from "node:assert/strict";
import { test } from "node:test";
import { Sandbox } from "@vercel/sandbox";
import {
  setupSandbox,
  completed,
  failed,
} from "@/tests/support/integration/sandbox";

const WRONG_WORKSPACE = /legacy or different/;
const WRONG_REMOTE = /different workspace identity/;

const sandboxFixture = setupSandbox();

test("workspace uses namespace tags and preserves sessions within that namespace", async () => {
  const { repository, sandboxes, calls } = sandboxFixture();
  const first = await repository.claimExerciseWorkspace(1, "author", "Edit");
  assert.equal(first.harnessSessionId, "local-test-exercise-1");
  await sandboxes.getExerciseWorkspaceSandbox(first, "test");
  assert.equal(calls.at(-1)?.name, "local-test-exercise-workspace-1");
  assert.equal(calls.at(-1)?.tags?.namespace, "local-test");
  assert.ok(
    await repository.refreshExerciseWorkspaceLock(1, first.generationId)
  );
  assert.ok(
    await repository.releaseExerciseWorkspace(1, first.generationId, completed)
  );
  const next = await repository.claimExerciseWorkspace(
    1,
    "author",
    "Edit again"
  );
  assert.equal(next.harnessSessionId, first.harnessSessionId);
  assert.deepEqual(next.harnessResumeState, completed.harnessResumeState);
  assert.equal(next.recover, false);
  await assert.rejects(
    sandboxes.getExerciseWorkspaceSandbox(
      {
        ...next,
        sandboxName: "production-exercise-workspace-1",
      },
      "test"
    ),
    WRONG_WORKSPACE
  );
  assert.ok(
    await repository.releaseExerciseWorkspace(1, next.generationId, completed)
  );
});

test("cloned workspace is rejected before SDK access or stale resume reuse", async (t) => {
  const { database, repository, configModule, calls } = sandboxFixture();
  const first = await repository.claimExerciseWorkspace(
    1,
    "author",
    "Original"
  );
  await repository.releaseExerciseWorkspace(1, first.generationId, completed);
  const original = await repository.claimExerciseWorkspace(
    1,
    "author",
    "Resume"
  );
  assert.deepEqual(original.harnessResumeState, completed.harnessResumeState);
  const count = calls.length;
  const beforeClaim = await database.query.exerciseChatGeneration.findMany();
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "preview-pr-31",
  });
  await assert.rejects(
    repository.claimExerciseWorkspace(1, "author", "Foreign"),
    WRONG_WORKSPACE
  );
  assert.equal(calls.length, count);
  assert.equal(
    await repository.releaseExerciseWorkspace(1, original.generationId, failed),
    null
  );
  assert.deepEqual(
    await database.query.exerciseChatGeneration.findMany(),
    beforeClaim
  );
});

test("retry starts a fresh sandbox from the last checkpoint without failed session state", async () => {
  const { repository, sandboxes, calls, writes } = sandboxFixture();
  const edit = await repository.claimExerciseWorkspace(
    1,
    "author",
    "Cancelled edit"
  );
  await sandboxes.getExerciseWorkspaceSandbox(edit, "test");
  await repository.releaseExerciseWorkspace(1, edit.generationId, {
    lastError: "exercise.GENERATION_CANCELLED",
    status: "ERROR",
  });
  const retry = await repository.claimExerciseWorkspace(1, "author", "Retry");
  assert.equal(retry.harnessResumeState, null);
  assert.equal(retry.checkpointBlobKey, completed.codeBlobKey);
  const start = calls.length;
  const { mode, sandbox } = await sandboxes.getExerciseWorkspaceSandbox(
    retry,
    "test"
  );
  assert.equal(mode, "recovered");
  assert.deepEqual(
    calls.slice(start).map(({ method }) => method),
    ["get", "delete", "create"]
  );
  assert.equal(writes.at(-1)?.name, sandbox.name);
  assert.equal(writes.at(-1)?.paths.length, 4);
  assert.ok(
    await repository.releaseExerciseWorkspace(1, retry.generationId, completed)
  );
});

test("recovery refuses to replace a differently tagged sandbox with the expected name", async (t) => {
  const { identity, repository, sandboxes, calls, fakeSandbox } =
    sandboxFixture();
  const edit = await repository.claimExerciseWorkspace(1, "author", "Edit");
  await repository.releaseExerciseWorkspace(1, edit.generationId, failed);
  const retry = await repository.claimExerciseWorkspace(1, "author", "Retry");
  const remote = fakeSandbox(identity.getWorkspaceIdentity(1).sandboxName);
  remote.tags = { ...remote.tags, purpose: "exercise-preview" };
  t.mock.method(Sandbox, "get", () =>
    Promise.resolve(remote as unknown as Sandbox)
  );
  const count = calls.length;
  await assert.rejects(
    sandboxes.getExerciseWorkspaceSandbox(retry, "test"),
    WRONG_REMOTE
  );
  assert.equal(calls.length, count);
  await repository.releaseExerciseWorkspace(1, retry.generationId, failed);
});
