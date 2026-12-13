import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, mock, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { APIError, Sandbox, Snapshot } from "@vercel/sandbox";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import { createZipBuffer } from "@/lib/zip";
import { mockServerConfig } from "@/tests/support/mock-server-config";

const INVALID_NAMESPACE = /SANDBOX_NAMESPACE/;
const WRONG_WORKSPACE = /legacy or different/;
const WRONG_REMOTE = /different workspace identity/;
const failed = {
  lastError: "exercise.GENERATION_FAILED",
  status: "ERROR",
} as const;
const completed = {
  codeBlobKey: "generations/test.zip",
  harnessResumeState: { session: "saved" },
  status: "COMPLETED",
  summary: "Saved version",
} as const;
const postgres = new PGlite();
const database = drizzle(postgres, { schema });
const calls: {
  method: string;
  name: string;
  ports?: number[];
  tags?: Record<string, string>;
}[] = [];
const commands: { cmd: string; args: string[] }[] = [];
const writes: { name: string; paths: string[] }[] = [];
let identity: typeof import("@/lib/sandbox/identity");
let repository: typeof import("@/lib/ai/agents/common/workspace-repository");
let sandboxes: typeof import("@/lib/ai/agents/common/exercise-workspace");
let configModule: Awaited<ReturnType<typeof mockServerConfig>>;

function fakeSandbox(name: string) {
  return {
    delete: () => {
      calls.push({ method: "delete", name });
      return Promise.resolve();
    },
    domain: () => "https://preview.example.invalid",
    extendTimeout: () => Promise.resolve(),
    name,
    tags: calls.findLast((call) => call.name === name && call.tags)?.tags,
    runCommand: (command: { cmd: string; args: string[] }) => {
      commands.push(command);
      return Promise.resolve({ exitCode: 0 });
    },
    writeFiles: (files: { path: string }[]) => {
      writes.push({ name, paths: files.map(({ path }) => path) });
      return Promise.resolve();
    },
  };
}

before(async () => {
  // No configured database or Sandbox/Gateway credentials are used by this suite.
  process.env.DATABASE_URL = "postgresql://audit:audit@localhost:5432/audit";
  process.env.SANDBOX_NAMESPACE = "local-test";
  process.env.VERCEL_ENV = "development";
  configModule = await mockServerConfig();
  identity = await import("@/lib/sandbox/identity");
  for (const file of [
    "0000_sudden_sunspot.sql",
    "0001_charming_aaron_stack.sql",
    "0002_romantic_frog_thor.sql",
    "0004_overrated_sebastian_shaw.sql",
    "0005_lazy_thunderbird.sql",
    "0006_many_red_shift.sql",
    "0007_boring_the_spike.sql",
    "0008_last_jackpot.sql",
    "0009_public_sage.sql",
    "0010_exercise_requirement_drafts.sql",
  ]) {
    // oxlint-disable-next-line no-await-in-loop -- Apply migrations in order.
    await postgres.exec(await readFile(`drizzle/${file}`, "utf-8"));
  }
  await postgres.exec(`
    INSERT INTO users (id, email, name) VALUES ('author', 'author@example.invalid', 'Author');
    INSERT INTO exercises (id, slug, display_name, creator_id) VALUES (1, 'test', 'Test', 'author');
    INSERT INTO exercise_chat_generation (exercise_id, user_id, prompt, status, code_blob_key, sandbox_id)
      VALUES (1, 'author', 'Test', 'COMPLETED', 'generations/test.zip', 'production-exercise-preview-1-1234abcd');
  `);
  const { db } = await import("@/lib/db");
  Object.assign(db.query, database.query);
  mock.method(
    db,
    "transaction",
    database.transaction.bind(database) as unknown as typeof db.transaction
  );
  mock.method(
    db,
    "insert",
    database.insert.bind(database) as unknown as typeof db.insert
  );
  mock.method(
    db,
    "update",
    database.update.bind(database) as unknown as typeof db.update
  );

  mock.method(Snapshot, "list", (() =>
    Promise.resolve([
      { id: "isolated-test-snapshot", status: "created" },
    ])) as unknown as typeof Snapshot.list);
  mock.method(Sandbox, "getOrCreate", ((options: {
    name: string;
    tags: Record<string, string>;
  }) => {
    calls.push({ method: "getOrCreate", ...options });
    return Promise.resolve(fakeSandbox(options.name));
  }) as unknown as typeof Sandbox.getOrCreate);
  mock.method(Sandbox, "create", ((options: {
    name: string;
    ports?: number[];
    tags: Record<string, string>;
  }) => {
    calls.push({ method: "create", ...options });
    return Promise.resolve(fakeSandbox(options.name));
  }) as unknown as typeof Sandbox.create);
  mock.method(Sandbox, "get", (({ name }: { name: string }) => {
    calls.push({ method: "get", name });
    return Promise.resolve(fakeSandbox(name));
  }) as unknown as typeof Sandbox.get);
  const archive = createZipBuffer(
    ["config.tsx", "exercise.tsx", "results.tsx", "schema.ts"].map(
      (suffix) => ({
        content: Buffer.from("// test"),
        path: `app/exercises/test/test.${suffix}`,
      })
    )
  );
  mock.method(globalThis, "fetch", (url: string | URL | Request) =>
    Promise.resolve(
      (url instanceof Request ? url.url : url.toString()).includes(
        "generations/"
      )
        ? new Response(new Uint8Array(archive))
        : new Response("ready")
    )
  );
  process.env.NEXT_PUBLIC_BLOB_URL = "https://blob.example.invalid";
  repository = await import("@/lib/ai/agents/common/workspace-repository");
  sandboxes = await import("@/lib/ai/agents/common/exercise-workspace");
});

after(async () => {
  mock.restoreAll();
  await postgres.close();
});

test("namespace is mandatory, validated without lossy normalization and bounded", (t) => {
  const { getPreviewSandboxName, getSandboxNamespace } = identity;
  for (const value of [
    "",
    "Production",
    " preview ",
    "../prod",
    "-prod",
    "prod-",
    "a".repeat(25),
  ]) {
    assert.throws(() => getSandboxNamespace(value), INVALID_NAMESPACE);
  }
  assert.equal(getSandboxNamespace("preview-pr-31"), "preview-pr-31");
  assert.equal(getSandboxNamespace("a"), "a");
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "a".repeat(24),
  });
  assert.ok(getPreviewSandboxName(2_147_483_647).length <= 63);
});

test("same IDs get distinct identities; preview matching is exact", (t) => {
  const {
    assertWorkspaceIdentity,
    canReusePreviewSandbox,
    getPreviewSandboxName,
    getWorkspaceIdentity,
  } = identity;
  const override = t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "production",
  });
  const production = getWorkspaceIdentity(1);
  const preview = getPreviewSandboxName(1);
  override.mock.restore();
  const local = getWorkspaceIdentity(1);
  assert.notEqual(production.sandboxName, local.sandboxName);
  assert.notEqual(production.harnessSessionId, local.harnessSessionId);
  assert.equal(canReusePreviewSandbox(preview, 1), false);
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-11-1234abcd", 1),
    false
  );
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-1-1234abcd-extra", 1),
    false
  );
  assert.equal(canReusePreviewSandbox("exercise-preview-1-1234abcd", 1), false);
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-1-1234abcd", 1),
    true
  );
  assert.throws(
    () =>
      assertWorkspaceIdentity(
        { harnessSessionId: "exercise-1", sandboxName: null },
        1
      ),
    WRONG_WORKSPACE
  );
  assert.throws(
    () =>
      assertWorkspaceIdentity(
        {
          harnessSessionId: local.harnessSessionId,
          sandboxName: production.sandboxName,
        },
        1
      ),
    WRONG_WORKSPACE
  );
});

test("workspace uses namespace tags and preserves sessions within that namespace", async () => {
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
  assert.deepEqual(
    await database.query.exerciseChatGeneration.findMany(),
    beforeClaim
  );
  assert.equal(await repository.releaseExerciseWorkspace(1, 1, failed), null);
});

test("retry starts a fresh sandbox from the last checkpoint without failed session state", async () => {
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

test("foreign previews are recreated, current previews are reusable", async () => {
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
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: undefined,
  });
  const count = calls.length;
  await assert.rejects(
    repository.claimExerciseWorkspace(2, "author", "Missing namespace"),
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
  assert.equal((await database.query.exerciseWorkspaces.findMany()).length, 1);
});

test("only one competing generation can claim and release a workspace", async () => {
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

test("recovery refuses to replace a differently tagged sandbox with the expected name", async (t) => {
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

test("a failed checkpoint write rolls back the session and lock release", async () => {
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
