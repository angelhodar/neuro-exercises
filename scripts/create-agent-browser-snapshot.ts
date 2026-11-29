import { Sandbox } from "@vercel/sandbox";
import {
  AGENT_BROWSER_IMAGE,
  installAgentBrowser,
} from "./agent-browser-sandbox";

const SNAPSHOT_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;

async function main() {
  const sandbox = await Sandbox.create({
    image: AGENT_BROWSER_IMAGE,
    name: `agent-browser-build-${crypto.randomUUID().slice(0, 8)}`,
    persistent: false,
    tags: { purpose: "agent-browser-snapshot" },
    timeout: 5 * 60_000,
  });
  console.log(`Installing agent-browser and Chrome in ${sandbox.name}`);

  try {
    await installAgentBrowser(sandbox);
    const snapshot = await sandbox.snapshot({
      expiration: SNAPSHOT_EXPIRATION_MS,
    });
    console.log(`AGENT_BROWSER_SNAPSHOT_ID=${snapshot.snapshotId}`);
    console.log(
      `Expires at: ${snapshot.expiresAt?.toISOString() ?? "unknown"}`
    );
  } catch (error) {
    // A successful snapshot stops the builder; clean up if creation fails.
    await sandbox.stop().catch((stopError: unknown) => {
      console.error(`Failed to stop ${sandbox.name}:`, stopError);
    });
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
