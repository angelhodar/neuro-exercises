const main = async () => {
  const [argument] = process.argv.slice(2);
  const isDeployment = argument === "--deploy";

  if (argument?.startsWith("--") && !isDeployment) {
    console.error("Unknown option. Use --deploy or a sandbox name");
    process.exitCode = 1;
    return;
  }

  const { config } = await import("@/lib/config");
  const commitSha = config.VERCEL_GIT_COMMIT_SHA ?? "unknown";

  if (isDeployment) {
    if (!config.VERCEL) {
      console.info("Snapshot skipped: not running on Vercel.");
      return;
    }

    if (config.VERCEL_GIT_COMMIT_REF !== "main") {
      console.info(
        `Snapshot skipped: branch is "${config.VERCEL_GIT_COMMIT_REF}", not "main".`
      );
      return;
    }

    console.info(
      `Creating sandbox snapshot for commit ${commitSha.slice(0, 7)}...`
    );
  }

  const sandboxName = isDeployment
    ? undefined
    : (argument ?? config.SANDBOX_NAME);

  const { createSnapshot } = await import("@/lib/sandbox/snapshot");
  const startTime = Date.now();
  const snapshot = await createSnapshot(sandboxName || undefined);

  if (isDeployment) {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.info(`Snapshot created successfully in ${elapsed}s`);
    console.info(`Commit: ${commitSha}`);
  }

  console.info(`Snapshot ID: ${snapshot.snapshotId}`);
  console.info(`Expires at: ${snapshot.expiresAt?.toISOString() ?? "unknown"}`);
};

void main().catch(() => {
  console.error("Could not create the exercise implementator snapshot");
  process.exitCode = 1;
});
