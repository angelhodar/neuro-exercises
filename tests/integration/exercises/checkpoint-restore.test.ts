import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import type { Sandbox } from "@vercel/sandbox";
import { createZipBuffer } from "@/lib/zip";
import { files, slug } from "@/tests/support/integration/checkpoint";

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
