import type { Sandbox } from "@vercel/sandbox";
import {
  exerciseDirectory,
  validateCheckpointFiles,
} from "@/lib/ai/agents/common/checkpoint-files";
import { config } from "@/lib/config";
import { uploadBlob } from "@/lib/storage/server";
import { createZipBuffer } from "@/lib/zip";

async function collectExerciseFiles(
  sandbox: Sandbox,
  slug: string,
  signal?: AbortSignal
) {
  const directory = exerciseDirectory(slug);

  const symlinks = await sandbox.runCommand({
    args: [directory, "-type", "l", "-print"],
    cmd: "find",
    cwd: config.SANDBOX_PROJECT_DIR,
    signal,
  });

  if (symlinks.exitCode !== 0) {
    throw new Error("No se pudo verificar la carpeta del ejercicio");
  }
  if ((await symlinks.stdout()).trim()) {
    throw new Error("El ejercicio no puede contener enlaces simbólicos");
  }

  const result = await sandbox.runCommand({
    args: [directory, "-type", "f", "-print0"],
    cmd: "find",
    cwd: config.SANDBOX_PROJECT_DIR,
    signal,
  });

  if (result.exitCode !== 0) {
    throw new Error("No se encontró la carpeta del ejercicio");
  }

  const paths = (await result.stdout()).split("\0").filter(Boolean);

  validateCheckpointFiles(slug, paths);

  return await Promise.all(
    paths.map(async (path) => {
      const content = await sandbox.readFileToBuffer(
        {
          path: `${config.SANDBOX_PROJECT_DIR}/${path}`,
        },
        { signal }
      );
      if (!content) {
        throw new Error(`No se pudo leer ${path}`);
      }
      return { content, path };
    })
  );
}

async function verifyExercise(
  sandbox: Sandbox,
  slug: string,
  signal?: AbortSignal
) {
  const directory = exerciseDirectory(slug);
  const typecheck = await sandbox.runCommand({
    args: ["run", "ts-check"],
    cmd: "pnpm",
    cwd: config.SANDBOX_PROJECT_DIR,
    signal,
  });

  if (typecheck.exitCode !== 0) {
    const output = (await typecheck.stderr()) || (await typecheck.stdout());
    throw new Error(
      `La comprobación de tipos falló:\n${output.slice(0, 5000)}`
    );
  }

  const lint = await sandbox.runCommand({
    args: ["run", "check", directory],
    cmd: "pnpm",
    cwd: config.SANDBOX_PROJECT_DIR,
    signal,
  });

  if (lint.exitCode !== 0) {
    const output = (await lint.stderr()) || (await lint.stdout());
    throw new Error(
      `La comprobación de formato falló:\n${output.slice(0, 5000)}`
    );
  }
}

export async function createExerciseCheckpoint(
  sandbox: Sandbox,
  slug: string,
  signal?: AbortSignal
) {
  const files = await collectExerciseFiles(sandbox, slug, signal);
  await verifyExercise(sandbox, slug, signal);
  signal?.throwIfAborted();
  const zip = createZipBuffer(files);
  const blob = await uploadBlob(`generations/${crypto.randomUUID()}.zip`, zip, {
    abortSignal: signal,
  });
  return blob.pathname;
}
