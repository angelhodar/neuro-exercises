import type { Sandbox } from "@vercel/sandbox";
import { config } from "@/lib/config";
import { createBlobUrl } from "@/lib/utils/blob";
import { extractFiles } from "@/lib/zip";

const CHECKPOINT_FILE = /^generations\/[a-z0-9_-]+\.zip$/i;
const REQUIRED_FILES = [
  "config.tsx",
  "exercise.tsx",
  "results.tsx",
  "schema.ts",
];

export function exerciseDirectory(slug: string) {
  if (
    !slug ||
    slug.startsWith(".") ||
    slug.includes("/") ||
    slug.includes("\\") ||
    slug.includes("\0") ||
    slug === "[slug]"
  ) {
    throw new Error("Invalid exercise slug");
  }
  return `app/exercises/${slug}`;
}

export function validateCheckpointFiles(slug: string, paths: string[]) {
  const directory = exerciseDirectory(slug);
  const seen = new Set<string>();
  for (const path of paths) {
    if (
      !path.startsWith(`${directory}/`) ||
      path.includes("\\") ||
      path.includes("\0") ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      seen.has(path)
    ) {
      throw new Error(`Ruta de archivo no permitida: ${path}`);
    }
    seen.add(path);
  }
  for (const suffix of REQUIRED_FILES) {
    const required = `${directory}/${slug}.${suffix}`;
    if (!seen.has(required)) {
      throw new Error(`Falta el archivo requerido: ${required}`);
    }
  }
}

export async function restoreCheckpoint(
  sandbox: Sandbox,
  slug: string,
  codeBlobKey: string | null,
  signal?: AbortSignal
) {
  if (codeBlobKey === null) {
    return;
  }
  if (!CHECKPOINT_FILE.test(codeBlobKey)) {
    throw new Error("Invalid saved exercise checkpoint reference");
  }
  const directory = exerciseDirectory(slug);
  const response = await fetch(createBlobUrl(codeBlobKey), {
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    throw new Error(`No se pudo recuperar el código: ${response.statusText}`);
  }
  const files = extractFiles(Buffer.from(await response.arrayBuffer()));
  validateCheckpointFiles(
    slug,
    files.map(({ path }) => path)
  );

  // Stage outside the project so a failed write cannot mix versions. A newer
  // base snapshot or reused preview may contain files this version removed.
  const staging = `/vercel/sandbox/checkpoint-${crypto.randomUUID()}`;
  await sandbox.writeFiles(
    files.map(({ content, path }) => ({
      content,
      path: `${staging}/${path.slice(directory.length + 1)}`,
    })),
    { signal }
  );
  const replaced = await sandbox.runCommand({
    args: [
      "-e",
      `const fs = require("node:fs");
       const [staging, target] = process.argv.slice(1);
       const previous = staging + "-previous";
       let moved = false;
       try { fs.renameSync(target, previous); moved = true; }
       catch (error) { if (error.code !== "ENOENT") throw error; }
       try { fs.renameSync(staging, target); }
       catch (error) {
         if (moved) fs.renameSync(previous, target);
         throw error;
       }
       if (moved) fs.rmSync(previous, { recursive: true });`,
      staging,
      `${config.SANDBOX_PROJECT_DIR}/${directory}`,
    ],
    cmd: "node",
    signal,
  });
  if (replaced.exitCode !== 0) {
    throw new Error("Could not restore the saved exercise files");
  }
}
