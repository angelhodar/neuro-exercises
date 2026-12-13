import { before, beforeEach, mock } from "node:test";
import { Sandbox, Snapshot } from "@vercel/sandbox";
import { createZipBuffer } from "@/lib/zip";
import { setupDatabase } from "@/tests/support/integration/database";
import { mockServerConfig } from "@/tests/support/mock-server-config";

export const failed = {
  lastError: "exercise.GENERATION_FAILED",
  status: "ERROR",
} as const;
export const completed = {
  codeBlobKey: "generations/test.zip",
  harnessResumeState: { session: "saved" },
  status: "COMPLETED",
  summary: "Saved version",
} as const;

export function setupSandbox() {
  const { database, postgres } = setupDatabase();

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

    process.env.SANDBOX_NAMESPACE = "local-test";
    process.env.VERCEL_ENV = "development";
    configModule = await mockServerConfig();
    identity = await import("@/lib/sandbox/identity");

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

  beforeEach(async () => {
    calls.length = 0;
    commands.length = 0;
    writes.length = 0;
    await postgres.exec(`
    TRUNCATE users, exercises RESTART IDENTITY CASCADE;

    INSERT INTO users (id, email, name) VALUES ('author', 'author@example.invalid', 'Author');
    INSERT INTO exercises (id, slug, display_name, creator_id) VALUES (1, 'test', 'Test', 'author');
    INSERT INTO exercise_chat_generation (exercise_id, user_id, prompt, status, code_blob_key, sandbox_id)
      VALUES (1, 'author', 'Test', 'COMPLETED', 'generations/test.zip', 'production-exercise-preview-1-1234abcd');
  `);
  });
  return () => ({
    database,
    postgres,
    identity,
    repository,
    sandboxes,
    configModule,
    calls,
    commands,
    writes,
    fakeSandbox,
  });
}
