import { setTimeout as delay } from "node:timers/promises";
import { Sandbox } from "@vercel/sandbox";
import type { NetworkPolicy } from "@vercel/sandbox";
import { getLatestSnapshot } from "@/app/actions/snapshots";
import {
  getOrCreateExerciseWorkspace,
  updateExerciseWorkspace,
} from "@/lib/ai/agents/common/workspace-repository";
import { config } from "@/lib/config";
import { config as publicConfig } from "@/lib/config.client";
import type { Exercise } from "@/lib/db/schema";
import {
  assertWorkspaceIdentity,
  canReusePreviewSandbox,
  getPreviewSandboxName,
  getSandboxNamespace,
} from "@/lib/sandbox/identity";
import { createSnapshot } from "@/lib/sandbox/snapshot";
import { createBlobUrl } from "@/lib/utils";
import { extractFiles } from "@/lib/zip";

const DEV_SERVER_PORT = 3000;
const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;
const SNAPSHOT_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;
const CHECKPOINT_FILE = /^generations\/[a-z0-9_-]+\.zip$/i;

function createSandboxEnv(exercise: Exercise) {
  const serializedExercise = JSON.stringify(exercise);
  return [
    "NEXT_TELEMETRY_DISABLED=1",
    "NODE_ENV=development",
    // Marks the dev server as an exercise preview so next.config.ts can hide
    // the Next.js dev tools indicator.
    "SANDBOX_PREVIEW=1",
    `NEXT_PUBLIC_BLOB_URL=${publicConfig.NEXT_PUBLIC_BLOB_URL ?? ""}`,
    `SANDBOX_EXERCISE=${serializedExercise}`,
    `SANDBOX_EXERCISE_BASE64=${Buffer.from(serializedExercise).toString("base64")}`,
  ].join("\n");
}

async function writeSandboxEnv(
  sandbox: Sandbox,
  exercise: Exercise,
  signal?: AbortSignal
) {
  await sandbox.writeFiles(
    [
      {
        content: Buffer.from(createSandboxEnv(exercise)),
        path: `${config.SANDBOX_PROJECT_DIR}/.env`,
      },
    ],
    { signal }
  );
}

async function restoreCheckpoint(
  sandbox: Sandbox,
  codeBlobKey: string | null,
  review?: { signal: AbortSignal; slug: string }
) {
  if (!codeBlobKey) {
    return;
  }

  if (review && !CHECKPOINT_FILE.test(codeBlobKey)) {
    throw new Error("Invalid saved exercise checkpoint reference");
  }
  const response = await fetch(
    createBlobUrl(codeBlobKey),
    review ? { redirect: "error", signal: review.signal } : {}
  );
  if (!response.ok) {
    throw new Error(`No se pudo recuperar el código: ${response.statusText}`);
  }

  const files = extractFiles(Buffer.from(await response.arrayBuffer()));
  if (review) {
    const directory = `app/exercises/${review.slug}`;
    const paths = new Set(files.map(({ path }) => path));
    if (
      !["config.tsx", "exercise.tsx", "results.tsx", "schema.ts"].every(
        (suffix) => paths.has(`${directory}/${review.slug}.${suffix}`)
      ) ||
      files.some(
        ({ path }) =>
          !path.startsWith(`${directory}/`) ||
          path.split("/").includes("..") ||
          path.includes("\\")
      )
    ) {
      throw new Error("Invalid files in saved exercise checkpoint");
    }
    // A newer base snapshot may already include this slug. Keep only the files
    // in the checkpoint, including when it predates publication.
    const moved = await sandbox.runCommand({
      args: [
        "-e",
        'const fs = require("node:fs"); try { fs.renameSync(process.argv[1], process.argv[2]); } catch (error) { if (error.code !== "ENOENT") throw error; }',
        `${config.SANDBOX_PROJECT_DIR}/${directory}`,
        `/vercel/sandbox/review-base-${crypto.randomUUID()}`,
      ],
      cmd: "node",
      signal: review.signal,
    });
    if (moved.exitCode !== 0) {
      throw new Error("Could not isolate the saved exercise files");
    }
  }
  await sandbox.writeFiles(
    files.map((file) => ({
      content: file.content,
      path: `${config.SANDBOX_PROJECT_DIR}/${file.path}`,
    })),
    { signal: review?.signal }
  );
}

async function isDevServerRunning(sandbox: Sandbox) {
  try {
    return (await fetch(sandbox.domain(DEV_SERVER_PORT))).ok;
  } catch {
    return false;
  }
}

async function waitForUrl(
  url: string,
  errorMessage: string,
  maxWaitMs = 60_000
) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < maxWaitMs) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- Readiness polling must be sequential.
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // The dev server is still starting.
    }
    // oxlint-disable-next-line no-await-in-loop -- Wait before the next readiness probe.
    await delay(2000);
  }

  throw new Error(errorMessage);
}

async function ensureDevServer(sandbox: Sandbox) {
  if (await isDevServerRunning(sandbox)) {
    return;
  }

  await sandbox.runCommand({
    args: ["run", "dev"],
    cmd: "pnpm",
    cwd: config.SANDBOX_PROJECT_DIR,
    detached: true,
  });
  await waitForUrl(
    sandbox.domain(DEV_SERVER_PORT),
    "No se pudo iniciar la previsualización del ejercicio"
  );
}

async function getOrCreateBaseSnapshot() {
  const snapshot = await getLatestSnapshot();
  return snapshot ?? (await createSnapshot());
}

export async function getExerciseWorkspaceSandbox({
  checkpointBlobKey,
  exercise,
}: {
  checkpointBlobKey: string | null;
  exercise: Exercise;
}) {
  const workspace = await getOrCreateExerciseWorkspace(exercise.id);
  const identity = assertWorkspaceIdentity(workspace, exercise.id);
  const snapshot = await getOrCreateBaseSnapshot();

  const sandbox = await Sandbox.getOrCreate({
    keepLastSnapshots: { count: 1 },
    name: identity.sandboxName,
    onCreate: async (createdSandbox) => {
      await restoreCheckpoint(createdSandbox, checkpointBlobKey);
    },
    persistent: true,
    resume: true,
    snapshotExpiration: SNAPSHOT_EXPIRATION_MS,
    source: { snapshotId: snapshot.snapshotId, type: "snapshot" },
    tags: {
      exerciseId: String(exercise.id),
      namespace: identity.namespace,
      purpose: "exercise-workspace",
    },
    timeout: SANDBOX_TIMEOUT_MS,
  });

  await updateExerciseWorkspace(exercise.id, {
    baseCommitSha: config.VERCEL_GIT_COMMIT_SHA ?? null,
    lastActiveAt: new Date(),
    lastError: null,
    sandboxName: sandbox.name,
  });

  return sandbox;
}

export async function getGenerationPreviewSandbox({
  checkpointBlobKey,
  exercise,
  generationId,
  sandboxName,
}: {
  checkpointBlobKey: string;
  exercise: Exercise;
  generationId: number;
  sandboxName: string | null;
}) {
  const namespace = getSandboxNamespace();
  if (sandboxName && canReusePreviewSandbox(sandboxName, generationId)) {
    try {
      const existingSandbox = await Sandbox.get({ name: sandboxName });
      await existingSandbox.extendTimeout(15 * 60 * 1000);
      await restoreCheckpoint(existingSandbox, checkpointBlobKey);
      await writeSandboxEnv(existingSandbox, exercise);
      await ensureDevServer(existingSandbox);
      await waitForUrl(
        `${existingSandbox.domain(DEV_SERVER_PORT)}/exercises/${exercise.slug}`,
        "La versión del ejercicio no se pudo compilar"
      );
      return existingSandbox;
    } catch (error) {
      console.error("Failed to reuse generation preview sandbox:", error);
    }
  }

  const snapshot = await getOrCreateBaseSnapshot();
  const sandbox = await Sandbox.create({
    name: getPreviewSandboxName(generationId),
    persistent: false,
    ports: [DEV_SERVER_PORT],
    source: { snapshotId: snapshot.snapshotId, type: "snapshot" },
    tags: {
      exerciseId: String(exercise.id),
      generationId: String(generationId),
      namespace,
      purpose: "exercise-preview",
    },
    timeout: 15 * 60 * 1000,
  });

  await restoreCheckpoint(sandbox, checkpointBlobKey);
  await writeSandboxEnv(sandbox, exercise);
  await ensureDevServer(sandbox);
  await waitForUrl(
    `${sandbox.domain(DEV_SERVER_PORT)}/exercises/${exercise.slug}`,
    "La versión del ejercicio no se pudo compilar"
  );
  return sandbox;
}

function getReviewMediaHost() {
  const url = publicConfig.NEXT_PUBLIC_BLOB_URL;
  return url ? new URL(url).hostname : null;
}

export async function createReviewPreviewSandbox({
  checkpointBlobKey,
  exercise,
  generationId,
  reviewId,
  signal,
}: {
  checkpointBlobKey: string;
  exercise: Exercise;
  generationId: number;
  reviewId: string;
  signal: AbortSignal;
}) {
  if (
    !exercise.slug ||
    exercise.slug.startsWith(".") ||
    exercise.slug.includes("/") ||
    exercise.slug.includes("\\") ||
    exercise.slug === "[slug]"
  ) {
    throw new Error("Invalid exercise slug");
  }
  // A review cannot provision a new base snapshot or borrow an author's VM.
  const snapshot = await getLatestSnapshot();
  if (!snapshot) {
    throw new Error("No exercise base snapshot is configured");
  }
  const mediaHost = getReviewMediaHost();
  const hosts = ["fonts.googleapis.com", "fonts.gstatic.com"];
  if (mediaHost) {
    hosts.push(mediaHost);
  }
  const networkPolicy: NetworkPolicy = {
    allow: Object.fromEntries(
      hosts.map((host) => [
        host,
        [
          {
            match: { method: ["GET", "HEAD"] },
            transform: [{ headers: { Host: host } }],
          },
          { response: { statusCode: 403 } },
        ],
      ])
    ),
  };
  const sandbox = await Sandbox.create({
    name: `review-preview-${reviewId}`,
    networkPolicy,
    persistent: false,
    ports: [DEV_SERVER_PORT],
    signal,
    source: { snapshotId: snapshot.snapshotId, type: "snapshot" },
    tags: {
      exerciseId: String(exercise.id),
      generationId: String(generationId),
      namespace: getSandboxNamespace(),
      purpose: "exercise-review-preview",
    },
    timeout: 5 * 60 * 1000,
  });
  try {
    await restoreCheckpoint(sandbox, checkpointBlobKey, {
      signal,
      slug: exercise.slug,
    });
    await writeSandboxEnv(sandbox, exercise, signal);
    await sandbox.runCommand({
      args: [
        "run",
        "dev",
        "--hostname",
        "0.0.0.0",
        "--port",
        String(DEV_SERVER_PORT),
      ],
      cmd: "pnpm",
      cwd: config.SANDBOX_PROJECT_DIR,
      detached: true,
      signal,
    });
    return {
      sandbox,
      url: new URL(
        `/exercises/${encodeURIComponent(exercise.slug)}`,
        sandbox.domain(DEV_SERVER_PORT)
      ),
    };
  } catch (error) {
    await sandbox.stop({ signal: AbortSignal.timeout(8000) }).catch(() => {
      console.error("Could not stop the review preview");
    });
    throw error;
  }
}
