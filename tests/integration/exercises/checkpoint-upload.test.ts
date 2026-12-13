import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import type { Sandbox } from "@vercel/sandbox";
import { extractFiles } from "@/lib/zip";
import { files, slug } from "@/tests/support/integration/checkpoint";

const CHECKPOINT_PATH = /^generations\/[\da-f-]+\.zip$/;
const INVALID_PATH = /Ruta de archivo no permitida/;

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
      NEXT_PUBLIC_BLOB_URL: "https://blob.example.invalid",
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
