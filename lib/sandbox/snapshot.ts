import { execSync } from "node:child_process";
import { Sandbox } from "@vercel/sandbox";
import type { RequestLogger } from "evlog";
import { config } from "@/lib/config";

const LEADING_DOT_SLASH = /^\.\//;

export interface SnapshotInfo {
  expiresAt: Date | undefined;
  snapshotId: string;
}

function detectGitBranch(): string | null {
  try {
    const branch = execSync("git rev-parse --abbrev-ref HEAD", {
      cwd: process.cwd(),
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return branch || null;
  } catch {
    return null;
  }
}

let sourceRevision: string | undefined;

function getSnapshotSource() {
  sourceRevision ??=
    config.SANDBOX_BRANCH ??
    config.VERCEL_GIT_COMMIT_SHA ??
    detectGitBranch() ??
    "main";
  const nameRevision =
    config.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? sourceRevision;
  return {
    name: `exercise-base-${nameRevision}`.replaceAll(/[^a-zA-Z0-9_-]/g, "-"),
    revision: sourceRevision,
  };
}

export function getBaseSandboxName() {
  const { name } = getSnapshotSource();
  return name;
}

async function copySandboxVariants(sandbox: Sandbox) {
  const findResult = await sandbox.runCommand({
    args: [".", "-name", "*.sandbox.ts", "-o", "-name", "*.sandbox.tsx"],
    cmd: "find",
    cwd: config.SANDBOX_PROJECT_DIR,
  });
  const sandboxFiles = (await findResult.stdout())
    .split("\n")
    .map((f) => f.trim().replace(LEADING_DOT_SLASH, ""))
    .filter(Boolean);

  await Promise.all(
    sandboxFiles.map(async (src) => {
      const dst = src.replace(".sandbox.", ".");
      await sandbox.runCommand({
        args: [src, dst],
        cmd: "cp",
        cwd: config.SANDBOX_PROJECT_DIR,
      });
    })
  );
}

export async function createSnapshot(
  existingSandboxName?: string,
  log?: RequestLogger
): Promise<SnapshotInfo> {
  let sandbox: Sandbox;

  log?.set({ stage: "prepare_sandbox" });
  if (existingSandboxName) {
    sandbox = await Sandbox.get({ name: existingSandboxName });
  } else {
    const { name, revision } = getSnapshotSource();
    sandbox = await Sandbox.getOrCreate({
      image: "vercel/sandbox/node:26",
      name,
      persistent: true,
      ports: [3000],
      source: { revision, type: "git", url: config.REPO_URL },
      timeout: 600_000,
    });
  }

  log?.set({ stage: "install_dependencies" });
  const installResult = await sandbox.runCommand({
    args: ["install", "--frozen-lockfile"],
    cmd: "pnpm",
    cwd: config.SANDBOX_PROJECT_DIR,
  });
  if (installResult.exitCode !== 0) {
    log?.set({ exitCode: installResult.exitCode });
    throw new Error("Could not install snapshot dependencies");
  }

  log?.set({ stage: "copy_variants" });
  await copySandboxVariants(sandbox);

  log?.set({ stage: "create_snapshot" });
  const snap = await sandbox.snapshot();

  return {
    expiresAt: snap.expiresAt,
    snapshotId: snap.snapshotId,
  };
}
