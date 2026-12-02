import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, mock, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { Sandbox, Snapshot } from "@vercel/sandbox";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/lib/db/schema";
import { createZipBuffer } from "@/lib/zip";
import { mockServerConfig } from "@/tests/support/mock-server-config";

const INVALID_NAMESPACE = /SANDBOX_NAMESPACE/;
const WRONG_WORKSPACE = /legacy or different/;
const FOREIGN_SANDBOX = /different namespace/;
const postgres = new PGlite();
const database = drizzle(postgres, { schema });
const calls: {
  method: string;
  name: string;
  ports?: number[];
  tags?: Record<string, string>;
}[] = [];
const commands: { cmd: string; args: string[] }[] = [];
let identity: typeof import("@/lib/sandbox/identity");
let repository: typeof import("@/lib/ai/agents/common/workspace-repository");
let sandboxes: typeof import("@/lib/ai/agents/common/exercise-workspace");
let configModule: Awaited<ReturnType<typeof mockServerConfig>>;

function fakeSandbox(name: string) {
  return {
    domain: () => "https://preview.example.invalid",
    extendTimeout: () => Promise.resolve(),
    name,
    runCommand: (command: { cmd: string; args: string[] }) => {
      commands.push(command);
      return Promise.resolve({ exitCode: 0 });
    },
    writeFiles: () => Promise.resolve(),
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
    INSERT INTO exercise_chat_generation (id, exercise_id, user_id, prompt, status, code_blob_key, sandbox_id)
      VALUES (1, 1, 'author', 'Test', 'COMPLETED', 'generations/test.zip', 'production-exercise-preview-1-1234abcd');
  `);
  const { db } = await import("@/lib/db");
  Object.assign(db.query, database.query);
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
  const first = await repository.getOrCreateExerciseWorkspace(1);
  assert.equal(first.harnessSessionId, "local-test-exercise-1");
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  await sandboxes.getExerciseWorkspaceSandbox({
    checkpointBlobKey: null,
    exercise,
  });
  assert.equal(calls.at(-1)?.name, "local-test-exercise-workspace-1");
  assert.equal(calls.at(-1)?.tags?.namespace, "local-test");
  assert.equal(
    (await repository.getOrCreateExerciseWorkspace(1)).harnessSessionId,
    first.harnessSessionId
  );
  assert.ok(await repository.claimExerciseWorkspace(1, 1));
  assert.equal(await repository.claimExerciseWorkspace(1, 1), null);
  assert.ok(await repository.refreshExerciseWorkspaceLock(1, 1));
  assert.ok(await repository.releaseExerciseWorkspace(1, 1));
  await assert.rejects(
    repository.updateExerciseWorkspace(1, {
      sandboxName: "production-exercise-workspace-1",
    }),
    FOREIGN_SANDBOX
  );
});

test("cloned workspace is rejected before SDK access or stale resume reuse", async (t) => {
  const count = calls.length;
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "preview-pr-31",
  });
  const exercise = await database.query.exercises.findFirst();
  assert.ok(exercise);
  await assert.rejects(
    sandboxes.getExerciseWorkspaceSandbox({
      checkpointBlobKey: null,
      exercise,
    }),
    WRONG_WORKSPACE
  );
  assert.equal(calls.length, count);
  assert.equal(await repository.releaseExerciseWorkspace(1, 1, {}), null);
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
    repository.getOrCreateExerciseWorkspace(2),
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
  const [first, second] = await database
    .insert(schema.exerciseChatGeneration)
    .values([
      {
        exerciseId: exercise.id,
        id: 2,
        prompt: "First",
        status: "PENDING",
        userId: "author",
      },
      {
        exerciseId: exercise.id,
        id: 3,
        prompt: "Second",
        status: "PENDING",
        userId: "author",
      },
    ])
    .returning();
  const claims = await Promise.all([
    repository.claimExerciseWorkspace(exercise.id, first.id),
    repository.claimExerciseWorkspace(exercise.id, second.id),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const [winner, loser] = claims[0] ? [first, second] : [second, first];
  assert.equal(
    await repository.refreshExerciseWorkspaceLock(exercise.id, loser.id),
    null
  );
  assert.equal(
    await repository.releaseExerciseWorkspace(exercise.id, loser.id),
    null
  );
  assert.ok(await repository.releaseExerciseWorkspace(exercise.id, winner.id));
  assert.ok(await repository.claimExerciseWorkspace(exercise.id, loser.id));
});
