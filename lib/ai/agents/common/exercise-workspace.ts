import { setTimeout as delay } from "node:timers/promises";
import { APIError, Sandbox } from "@vercel/sandbox";
import type { NetworkPolicy } from "@vercel/sandbox";
import { getLatestSnapshot } from "@/app/actions/snapshots";
import {
  exerciseDirectory,
  restoreCheckpoint,
} from "@/lib/ai/agents/common/checkpoint-files";
import type { WorkspaceClaim } from "@/lib/ai/agents/common/workspace-repository";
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

const DEV_SERVER_PORT = 3000;
const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;
const SNAPSHOT_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;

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

export async function getExerciseWorkspaceSandbox(
  workspace: WorkspaceClaim,
  slug: string,
  signal?: AbortSignal
) {
  const { exerciseId, checkpointBlobKey, recover } = workspace;
  const identity = assertWorkspaceIdentity(workspace, exerciseId);
  exerciseDirectory(slug);
  const snapshot = await getOrCreateBaseSnapshot();
  signal?.throwIfAborted();
  const options = {
    keepLastSnapshots: { count: 1 },
    name: identity.sandboxName,
    persistent: true,
    signal,
    snapshotExpiration: SNAPSHOT_EXPIRATION_MS,
    source: { snapshotId: snapshot.snapshotId, type: "snapshot" as const },
    tags: {
      exerciseId: String(exerciseId),
      namespace: identity.namespace,
      purpose: "exercise-workspace",
    },
    timeout: SANDBOX_TIMEOUT_MS,
  };

  if (recover) {
    // Overlaying a zip would leave files introduced by the failed turn.
    // Only retire the matching editing VM, never a preview or a foreign VM.
    const previous = await Sandbox.get({ name: options.name, signal }).catch(
      (error: unknown) => {
        if (error instanceof APIError && error.response.status === 404) {
          return null;
        }
        throw error;
      }
    );
    if (previous) {
      if (
        previous.name !== options.name ||
        Object.entries(options.tags).some(
          ([key, value]) => previous.tags?.[key] !== value
        )
      ) {
        throw new Error(
          "Cannot replace a sandbox with a different workspace identity"
        );
      }
      await previous.delete({ signal });
    }
    const sandbox = await Sandbox.create(options);
    await restoreCheckpoint(sandbox, slug, checkpointBlobKey, signal);
    return { mode: "recovered" as const, sandbox };
  }

  let created = false;
  const sandbox = await Sandbox.getOrCreate({
    ...options,
    onCreate: async (fresh) => {
      created = true;
      await restoreCheckpoint(fresh, slug, checkpointBlobKey, signal);
    },
    resume: true,
  });
  assertWorkspaceIdentity(
    { ...workspace, sandboxName: sandbox.name },
    exerciseId
  );
  return {
    mode: created ? ("created" as const) : ("reused" as const),
    sandbox,
  };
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
  exerciseDirectory(exercise.slug);
  async function preparePreview(sandbox: Sandbox) {
    await restoreCheckpoint(sandbox, exercise.slug, checkpointBlobKey);
    await writeSandboxEnv(sandbox, exercise);
    await ensureDevServer(sandbox);
    await waitForUrl(
      `${sandbox.domain(DEV_SERVER_PORT)}/exercises/${exercise.slug}`,
      "La versión del ejercicio no se pudo compilar"
    );
    return sandbox;
  }
  if (sandboxName && canReusePreviewSandbox(sandboxName, generationId)) {
    try {
      const existingSandbox = await Sandbox.get({ name: sandboxName });
      await existingSandbox.extendTimeout(15 * 60 * 1000);
      return await preparePreview(existingSandbox);
    } catch {
      // Prepare a fresh preview if the previous instance no longer works.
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

  return await preparePreview(sandbox);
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
  exerciseDirectory(exercise.slug);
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
    await restoreCheckpoint(sandbox, exercise.slug, checkpointBlobKey, signal);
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
