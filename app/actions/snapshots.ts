import { Snapshot } from "@vercel/sandbox";
import { exerciseErrors } from "@/lib/errors/catalog";
import { toErrorCause } from "@/lib/logs/error-details";
import { getBaseSandboxName } from "@/lib/sandbox/snapshot";
import type { SnapshotInfo } from "@/lib/sandbox/snapshot";

export async function getLatestSnapshot(): Promise<SnapshotInfo | null> {
  try {
    const snapshots = await Snapshot.list({
      limit: 1,
      name: getBaseSandboxName(),
      sortOrder: "desc",
    });

    for await (const snapshot of snapshots) {
      if (snapshot.status !== "created") {
        continue;
      }

      const expiresAt = snapshot.expiresAt
        ? new Date(snapshot.expiresAt)
        : undefined;

      if (!expiresAt || expiresAt.getTime() >= Date.now()) {
        return { expiresAt, snapshotId: snapshot.id };
      }
    }

    return null;
  } catch (error) {
    throw exerciseErrors.SNAPSHOT_LOOKUP_FAILED({ cause: toErrorCause(error) });
  }
}
