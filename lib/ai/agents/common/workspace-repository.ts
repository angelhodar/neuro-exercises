import { and, desc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import {
  exerciseChatGeneration as generations,
  exerciseWorkspaces as workspaces,
} from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import {
  assertWorkspaceIdentity,
  getWorkspaceIdentity,
} from "@/lib/sandbox/identity";

const WORKSPACE_LOCK_MS = 30 * 60 * 1000;

// Hold the row lock only while choosing the generation and its starting point.
// The renewable lease owns the workspace during the remote work.
export async function claimExerciseWorkspace(
  exerciseId: number,
  userId: string,
  prompt: string
) {
  const identity = getWorkspaceIdentity(exerciseId);
  return await db.transaction(async (tx) => {
    await tx
      .insert(workspaces)
      .values({ exerciseId, harnessSessionId: identity.harnessSessionId })
      .onConflictDoNothing({ target: workspaces.exerciseId });
    const [workspace] = await tx
      .select()
      .from(workspaces)
      .where(eq(workspaces.exerciseId, exerciseId))
      .for("update");
    assertWorkspaceIdentity(workspace, exerciseId);
    const now = new Date();
    if (
      workspace.activeGenerationId &&
      workspace.lockExpiresAt &&
      workspace.lockExpiresAt > now
    ) {
      throw exerciseErrors.GENERATION_BUSY();
    }

    const newestFirst = [desc(generations.createdAt), desc(generations.id)];
    const latest = await tx.query.exerciseChatGeneration.findFirst({
      columns: { codeBlobKey: true, id: true, status: true },
      orderBy: newestFirst,
      where: eq(generations.exerciseId, exerciseId),
    });
    if (!latest) {
      throw exerciseErrors.GENERATION_MISSING();
    }
    const checkpoint =
      latest.status === "COMPLETED" && latest.codeBlobKey
        ? latest
        : await tx.query.exerciseChatGeneration.findFirst({
            columns: { codeBlobKey: true },
            orderBy: newestFirst,
            where: and(
              eq(generations.exerciseId, exerciseId),
              eq(generations.status, "COMPLETED"),
              isNotNull(generations.codeBlobKey)
            ),
          });

    // Never give an expired writer's generation ID to its replacement.
    const interrupted =
      workspace.activeGenerationId !== null || latest.status === "GENERATING";
    const recover =
      interrupted || workspace.lastError !== null || latest.status === "ERROR";
    if (interrupted) {
      await tx
        .update(generations)
        .set({ status: "ERROR" })
        .where(
          and(
            eq(generations.exerciseId, exerciseId),
            eq(generations.status, "GENERATING")
          )
        );
    }
    const [generation] =
      latest.status === "PENDING"
        ? await tx
            .update(generations)
            .set({ status: "GENERATING" })
            .where(eq(generations.id, latest.id))
            .returning({ id: generations.id })
        : await tx
            .insert(generations)
            .values({ exerciseId, prompt, status: "GENERATING", userId })
            .returning({ id: generations.id });
    await tx
      .update(workspaces)
      .set({
        activeGenerationId: generation.id,
        lastActiveAt: now,
        lockExpiresAt: new Date(now.getTime() + WORKSPACE_LOCK_MS),
      })
      .where(eq(workspaces.id, workspace.id));

    return {
      checkpointBlobKey: checkpoint?.codeBlobKey ?? null,
      exerciseId,
      generationId: generation.id,
      harnessResumeState: recover ? null : workspace.harnessResumeState,
      harnessSessionId: workspace.harnessSessionId,
      recover,
      sandboxName: workspace.sandboxName,
    };
  });
}

export type WorkspaceClaim = Awaited<ReturnType<typeof claimExerciseWorkspace>>;

function ownsWorkspace(exerciseId: number, generationId: number) {
  const identity = getWorkspaceIdentity(exerciseId);
  return and(
    eq(workspaces.exerciseId, exerciseId),
    gt(workspaces.lockExpiresAt, new Date()),
    eq(workspaces.harnessSessionId, identity.harnessSessionId),
    or(
      isNull(workspaces.sandboxName),
      eq(workspaces.sandboxName, identity.sandboxName)
    ),
    eq(workspaces.activeGenerationId, generationId)
  );
}

export async function refreshExerciseWorkspaceLock(
  exerciseId: number,
  generationId: number
) {
  const now = new Date();
  const [workspace] = await db
    .update(workspaces)
    .set({
      lastActiveAt: now,
      lockExpiresAt: new Date(now.getTime() + WORKSPACE_LOCK_MS),
    })
    .where(ownsWorkspace(exerciseId, generationId))
    .returning({ id: workspaces.id });
  return workspace ?? null;
}

export type GenerationResult =
  | { status: "ERROR"; lastError: string }
  | {
      status: "COMPLETED";
      codeBlobKey: string;
      summary: string;
      harnessResumeState: Record<string, unknown>;
    };

// Publish the checkpoint and its matching session together, only for the owner.
export function releaseExerciseWorkspace(
  exerciseId: number,
  generationId: number,
  result: GenerationResult
) {
  return db.transaction(async (tx) => {
    const [released] = await tx
      .update(workspaces)
      .set({
        activeGenerationId: null,
        lastActiveAt: new Date(),
        lockExpiresAt: null,
        ...(result.status === "ERROR"
          ? {
              harnessResumeState: null,
              lastError: result.lastError,
            }
          : {
              baseCommitSha: config.VERCEL_GIT_COMMIT_SHA ?? null,
              harnessResumeState: result.harnessResumeState,
              lastError: null,
              sandboxName: getWorkspaceIdentity(exerciseId).sandboxName,
            }),
      })
      .where(ownsWorkspace(exerciseId, generationId))
      .returning({ id: workspaces.id });
    if (!released) {
      return null;
    }
    const [saved] = await tx
      .update(generations)
      .set(
        result.status === "ERROR"
          ? { status: "ERROR" }
          : {
              codeBlobKey: result.codeBlobKey,
              status: "COMPLETED",
              summary: result.summary,
            }
      )
      .where(
        and(
          eq(generations.id, generationId),
          eq(generations.exerciseId, exerciseId),
          eq(generations.status, "GENERATING")
        )
      )
      .returning({ id: generations.id });
    if (!saved) {
      throw exerciseErrors.GENERATION_FAILED();
    }
    return released;
  });
}
