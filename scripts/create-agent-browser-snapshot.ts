import { Sandbox } from "@vercel/sandbox";

const AGENT_BROWSER_IMAGE = "vercel/sandbox/node:26";
const AGENT_BROWSER_VERSION = "0.45.0";
const BROWSER_SNAPSHOT_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;
const PI_CODING_AGENT_VERSION = "1.6.1";

async function installBrowserTools(sandbox: Sandbox) {
  const npmInstall = await sandbox.runCommand("npm", [
    "install",
    "--global",
    `agent-browser@${AGENT_BROWSER_VERSION}`,
    `@earendil-works/pi-coding-agent@${PI_CODING_AGENT_VERSION}`,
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

async function main() {
  if (process.argv.length > 2) {
    console.error(
      "Use pnpm run sandbox:snapshot:agent-browser without arguments."
    );
    process.exitCode = 1;
    return;
  }

  // Load local environment settings before the SDK authenticates.
  await import("@/lib/config");

  const buildDate = new Date().toISOString().slice(0, 10);
  const buildId = crypto.randomUUID().slice(0, 8);

  const sandbox = await Sandbox.create({
    image: AGENT_BROWSER_IMAGE,
    name: `agent-browser-${AGENT_BROWSER_VERSION.replaceAll(".", "-")}-${buildDate}-${buildId}`,
    persistent: false,
    tags: {
      "agent-browser-version": AGENT_BROWSER_VERSION,
      "pi-coding-agent-version": PI_CODING_AGENT_VERSION,
      purpose: "agent-browser-snapshot",
    },
    timeout: 5 * 60_000,
  });
  console.info(`Installing agent-browser, Chrome, and Pi in ${sandbox.name}`);

  try {
    await installBrowserTools(sandbox);
    const snapshot = await sandbox.snapshot({
      expiration: BROWSER_SNAPSHOT_EXPIRATION_MS,
    });
    console.info(`AGENT_BROWSER_SNAPSHOT_ID=${snapshot.snapshotId}`);
    console.info(
      `Expires at: ${snapshot.expiresAt?.toISOString() ?? "unknown"}`
    );
  } catch (error) {
    // A successful snapshot stops the builder; clean up if creation fails.
    await sandbox.stop();
    throw error;
  }
}

void main().catch(() => {
  console.error("Could not create the agent browser snapshot");
  process.exitCode = 1;
});
