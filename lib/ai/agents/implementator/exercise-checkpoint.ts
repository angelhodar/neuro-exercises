import type { Sandbox } from "@vercel/sandbox";
import { config } from "@/lib/config";
import { uploadBlob } from "@/lib/storage/server";
import { createZipBuffer } from "@/lib/zip";

function exerciseDirectory(slug: string) {
  return `app/exercises/${slug}`;
}

async function collectExerciseFiles(sandbox: Sandbox, slug: string) {
  const directory = exerciseDirectory(slug);

  const symlinks = await sandbox.runCommand({
    args: [directory, "-type", "l", "-print"],
    cmd: "find",
    cwd: config.SANDBOX_PROJECT_DIR,
  });

  if ((await symlinks.stdout()).trim()) {
    throw new Error("El ejercicio no puede contener enlaces simbólicos");
  }

  const result = await sandbox.runCommand({
    args: [directory, "-type", "f", "-print0"],
    cmd: "find",
    cwd: config.SANDBOX_PROJECT_DIR,
  });

  if (result.exitCode !== 0) {
    throw new Error("No se encontró la carpeta del ejercicio");
  }

  const paths = (await result.stdout()).split("\0").filter(Boolean);

  const invalidPath = paths.find(
    (path) =>
      !path.startsWith(`${directory}/`) ||
      path.split("/").includes("..") ||
      path.includes("\\")
  );

  if (invalidPath) {
    throw new Error(`Ruta de archivo no permitida: ${invalidPath}`);
  }

  const requiredPaths = [
    `${directory}/${slug}.config.tsx`,
    `${directory}/${slug}.exercise.tsx`,
    `${directory}/${slug}.results.tsx`,
    `${directory}/${slug}.schema.ts`,
  ];
  const missingPath = requiredPaths.find((path) => !paths.includes(path));
  if (missingPath) {
    throw new Error(`Falta el archivo requerido: ${missingPath}`);
  }

  return await Promise.all(
    paths.map(async (path) => {
      const content = await sandbox.readFileToBuffer({
        path: `${config.SANDBOX_PROJECT_DIR}/${path}`,
      });
      if (!content) {
        throw new Error(`No se pudo leer ${path}`);
      }
      return { content, path };
    })
  );
}

async function verifyExercise(sandbox: Sandbox, slug: string) {
  const directory = exerciseDirectory(slug);
  const typecheck = await sandbox.runCommand({
    args: ["run", "ts-check"],
    cmd: "pnpm",
    cwd: config.SANDBOX_PROJECT_DIR,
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
  });

  if (lint.exitCode !== 0) {
    const output = (await lint.stderr()) || (await lint.stdout());
    throw new Error(
      `La comprobación de formato falló:\n${output.slice(0, 5000)}`
    );
  }
}

export async function createExerciseCheckpoint(sandbox: Sandbox, slug: string) {
  const files = await collectExerciseFiles(sandbox, slug);
  await verifyExercise(sandbox, slug);
  const zip = createZipBuffer(files);
  const blob = await uploadBlob(`generations/${crypto.randomUUID()}.zip`, zip);
  return blob.pathname;
}
