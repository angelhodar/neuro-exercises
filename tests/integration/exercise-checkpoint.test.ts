import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import type { Sandbox } from "@vercel/sandbox";
import { createZipBuffer, extractFiles } from "@/lib/zip";

const slug = "attention";
const files = ["config.tsx", "exercise.tsx", "results.tsx", "schema.ts"].map(
  (suffix) => ({
    content: Buffer.from(`// Checkpoint fixture: ${suffix}`),
    path: `app/exercises/${slug}/${slug}.${suffix}`,
  })
);
const CHECKPOINT_PATH = /^generations\/[\da-f-]+\.zip$/;
const INVALID_PATH = /Ruta de archivo no permitida/;
const INVALID_REFERENCE = /Invalid saved exercise checkpoint reference/;
const MISSING_FILE = /Falta el archivo requerido/;
const REPLACE_FAILED = /Could not restore the saved exercise files/;
const originalEnv = process.env;

before(() => {
  process.env = {
    ...originalEnv,
    NEXT_PUBLIC_BLOB_URL: "https://blob.example.invalid",
  };
});

after(() => {
  process.env = originalEnv;
});

function commandResult(stdout: string, exitCode = 0) {
  return Promise.resolve({
    exitCode,
    stderr: () => Promise.resolve("Check failed"),
    stdout: () => Promise.resolve(stdout),
  });
}

function sandbox({ listed = files, symlinks = "", failedCheck = "" } = {}) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the exercised Sandbox operations are implemented by this fake.
  return {
    readFileToBuffer: ({ path: filePath }: { path: string }) =>
      Promise.resolve(
        listed.find((file) => filePath.endsWith(`/${file.path}`))?.content ??
          null
      ),
    runCommand: ({ args, cmd }: { args: string[]; cmd: string }) =>
      cmd === "find"
        ? commandResult(
            args.includes("l")
              ? symlinks
              : listed.map((file) => file.path).join("\0")
          )
        : commandResult("", Number(args.includes(failedCheck))),
  } as unknown as Sandbox;
}

test(
  "only a complete, validated exercise is uploaded as a checkpoint",
  { timeout: 10_000 },
  async (t) => {
    const uploads: {
      archive: Buffer;
      authorization: string | undefined;
      pathname: string | null;
      storeId: string | string[] | undefined;
    }[] = [];
    const server = createServer((request, response) => {
      const pathname = new URL(
        request.url ?? "/",
        "http://localhost"
      ).searchParams.get("pathname");
      buffer(request)
        .then((archive) => {
          uploads.push({
            archive,
            authorization: request.headers.authorization,
            pathname,
            storeId: request.headers["x-vercel-blob-store-id"],
          });
          response.setHeader("content-type", "application/json");
          return response.end(
            JSON.stringify({
              pathname,
              url: `https://fixture.example.invalid/${pathname}`,
            })
          );
        })
        .catch(() => response.writeHead(400).end());
    });
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    t.after(() => {
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const previous = process.env;
    const claims = Buffer.from(
      JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString("base64url");
    const oidcToken = `e30.${claims}.fixture`;
    process.env = {
      ...previous,
      BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_stale_synthetic",
      BLOB_STORE_ID: "store_fixture",
      VERCEL_BLOB_API_URL: `http://127.0.0.1:${address.port}`,
      VERCEL_OIDC_TOKEN: oidcToken,
    };
    delete process.env.VERCEL_OIDC_TOKEN_FILE;
    t.after(() => {
      process.env = previous;
    });

    const { createExerciseCheckpoint } =
      await import("@/lib/ai/agents/implementator/exercise-checkpoint");
    await assert.rejects(
      createExerciseCheckpoint(sandbox({ listed: files.slice(0, -1) }), slug),
      {
        message:
          "Falta el archivo requerido: app/exercises/attention/attention.schema.ts",
      }
    );
    await assert.rejects(
      createExerciseCheckpoint(
        sandbox({ symlinks: "app/exercises/attention/shortcut" }),
        slug
      ),
      { message: "El ejercicio no puede contener enlaces simbólicos" }
    );
    await assert.rejects(
      createExerciseCheckpoint(
        sandbox({
          listed: [
            ...files,
            { path: "app/exercises/other/helper.ts", content: Buffer.from("") },
          ],
        }),
        slug
      ),
      INVALID_PATH
    );
    await assert.rejects(
      createExerciseCheckpoint(sandbox({ failedCheck: "ts-check" }), slug),
      { message: "La comprobación de tipos falló:\nCheck failed" }
    );
    await assert.rejects(
      createExerciseCheckpoint(sandbox({ failedCheck: "check" }), slug),
      { message: "La comprobación de formato falló:\nCheck failed" }
    );
    assert.equal(uploads.length, 0);

    const pathname = await createExerciseCheckpoint(sandbox(), slug);
    assert.match(pathname, CHECKPOINT_PATH);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].authorization, `Bearer ${oidcToken}`);
    assert.equal(uploads[0].pathname, pathname);
    assert.equal(uploads[0].storeId, "fixture");
    assert.deepEqual(extractFiles(uploads[0].archive), files);
  }
);

test("restore rejects invalid archives before writing and replaces the whole exercise directory", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "exercise-restore-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const target = path.join(root, slug);
  const staging = path.join(root, "staging");
  await mkdir(target);
  await writeFile(path.join(target, "obsolete.ts"), "old");
  const { restoreCheckpoint } =
    await import("@/lib/ai/agents/common/checkpoint-files");
  const key = "generations/attention.zip";
  let archive = createZipBuffer(files.slice(1));
  const fetch = t.mock.method(globalThis, "fetch", () =>
    Promise.resolve(new Response(new Uint8Array(archive)))
  );
  let stagedPath = "";
  let failMove = false;
  // Map the two sandbox paths to a temporary directory and run the actual swap there.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the file and command operations are exercised.
  const local = {
    async writeFiles(entries: typeof files) {
      stagedPath = path.dirname(entries[0].path);
      await mkdir(staging);
      await Promise.all(
        entries.map((entry) =>
          writeFile(
            path.join(staging, path.basename(entry.path)),
            entry.content
          )
        )
      );
    },
    async runCommand({ cmd, args }: { cmd: string; args: string[] }) {
      assert.equal(cmd, "node");
      assert.equal(args[2], stagedPath);
      assert.ok(args[3].endsWith(`/app/exercises/${slug}`));
      const source = failMove ? path.join(root, "missing") : staging;
      try {
        await promisify(execFile)(process.execPath, [
          ...args.slice(0, 2),
          source,
          target,
        ]);
        return { exitCode: 0 };
      } catch {
        return { exitCode: 1 };
      }
    },
  } as unknown as Sandbox;
  await assert.rejects(
    restoreCheckpoint(local, slug, "https://other.invalid/file.zip"),
    INVALID_REFERENCE
  );
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(restoreCheckpoint(local, slug, key), MISSING_FILE);
  archive = createZipBuffer([
    ...files,
    { path: "app/exercises/other/helper.ts", content: Buffer.from("extra") },
  ]);
  await assert.rejects(restoreCheckpoint(local, slug, key), INVALID_PATH);
  assert.equal(stagedPath, "");
  archive = createZipBuffer(files);
  await restoreCheckpoint(local, slug, key);
  assert.deepEqual(
    new Set(await readdir(target)),
    new Set(files.map((file) => path.basename(file.path)))
  );
  failMove = true;
  await assert.rejects(restoreCheckpoint(local, slug, key), REPLACE_FAILED);
  assert.deepEqual(
    await readFile(path.join(target, `${slug}.config.tsx`)),
    files[0].content
  );
});
