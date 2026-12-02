import { Sandbox } from "@vercel/sandbox";
import type { RequestLogger } from "evlog";
import { runOperatorCommand } from "@/lib/operator-log";

const AGENT_BROWSER_IMAGE = "vercel/sandbox/node:26";
const BROWSER_SNAPSHOT_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;

const [argument] = process.argv.slice(2);
const isDeployment = argument === "--deploy";
const logPrefix = isDeployment ? "[Deploy snapshot] " : "";

const log = {
  info(message: string) {
    console.info(`${logPrefix}${message}`);
  },
  error(message: string, ...details: unknown[]) {
    console.error(`${logPrefix}${message}`, ...details);
  },
};

async function installBrowserTools(sandbox: Sandbox) {
  const npmInstall = await sandbox.runCommand("npm", [
    "install",
    "--global",
    "agent-browser@0.45.0",
    "@earendil-works/pi-coding-agent@1.6.1",
  ]);
  if (npmInstall.exitCode !== 0) {
    throw new Error(`npm installation failed (exit ${npmInstall.exitCode})`);
  }

  // Use the CLI's distro-aware installer; this image doesn't have dnf.
  const browserInstall = await sandbox.runCommand("agent-browser", [
    "install",
    "--with-deps",
  ]);
  if (browserInstall.exitCode !== 0) {
    throw new Error(
      `agent-browser installation failed (exit ${browserInstall.exitCode})`
    );
  }
}

async function createBrowserSnapshot(event: RequestLogger) {
  const sandbox = await Sandbox.create({
    image: AGENT_BROWSER_IMAGE,
    name: `agent-browser-build-${crypto.randomUUID().slice(0, 8)}`,
    persistent: false,
    tags: { purpose: "agent-browser-snapshot" },
    timeout: 5 * 60_000,
  });
  log.info(`Installing agent-browser, Chrome, and Pi in ${sandbox.name}`);

  try {
    await installBrowserTools(sandbox);
    return await sandbox.snapshot({
      expiration: BROWSER_SNAPSHOT_EXPIRATION_MS,
    });
  } catch (error) {
    // A successful snapshot stops the builder; clean up if creation fails.
    await sandbox.stop().catch(() => {
      event.set({ cleanupFailed: true });
    });
    throw error;
  }
}

async function main(event: RequestLogger) {
  event.set({
    mode: isDeployment ? "deployment" : "manual",
    stage: "configuration",
  });
  const { config } = await import("@/lib/config");

  if (argument === "--agent-browser") {
    event.set({ stage: "browser_snapshot" });
    const snapshot = await createBrowserSnapshot(event);
    log.info(`AGENT_BROWSER_SNAPSHOT_ID=${snapshot.snapshotId}`);
    log.info(`Expires at: ${snapshot.expiresAt?.toISOString() ?? "unknown"}`);
    return;
  }

  if (argument?.startsWith("--") && !isDeployment) {
    log.error(
      "Unknown option. Use --agent-browser, --deploy, or a sandbox name."
    );
    throw new Error("Unsupported snapshot option");
  }

  const commitSha = config.VERCEL_GIT_COMMIT_SHA ?? "unknown";

  if (isDeployment) {
    if (!config.VERCEL) {
      event.set({ outcome: "skipped" });
      log.info("Not running on Vercel, skipping.");
      return;
    }

    if (config.VERCEL_GIT_COMMIT_REF !== "main") {
      event.set({ outcome: "skipped" });
      log.info(
        `Branch is "${config.VERCEL_GIT_COMMIT_REF}", not "main". Skipping.`
      );
      return;
    }

    log.info(
      `Creating sandbox snapshot for commit ${commitSha.slice(0, 7)}...`
    );
  }

  const sandboxName = isDeployment
    ? undefined
    : (argument ?? config.SANDBOX_NAME);

  const { createSnapshot } = await import("@/lib/sandbox/snapshot");
  event.set({ stage: "exercise_snapshot" });
  const startTime = Date.now();
  const snapshot = await createSnapshot(sandboxName || undefined, event);

  if (isDeployment) {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    log.info(`Snapshot created successfully in ${elapsed}s`);
    log.info(`Commit: ${commitSha}`);
  }

  log.info(`Snapshot ID: ${snapshot.snapshotId}`);
  log.info(`Expires at: ${snapshot.expiresAt?.toISOString() ?? "unknown"}`);
}

void runOperatorCommand("sandbox.snapshot", main);
