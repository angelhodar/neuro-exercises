import type { HarnessAgentSession } from "@ai-sdk/harness/agent";
import type { Sandbox } from "@vercel/sandbox";
import type { UIMessage } from "ai";
import type { RequestLogger } from "evlog";
import { z } from "zod";
import type { releaseExerciseWorkspace } from "@/lib/ai/agents/common/workspace-repository";
import { exerciseErrors } from "@/lib/errors/catalog";
import type { ExerciseGenerationUpdates } from "@/lib/exercises/generations";

interface GenerationDependencies {
  createCheckpoint: (sandbox: Sandbox, slug: string) => Promise<string>;
  refreshLock: (exerciseId: number, generationId: number) => Promise<unknown>;
  releaseWorkspace: (
    exerciseId: number,
    generationId: number,
    updates: Parameters<typeof releaseExerciseWorkspace>[2]
  ) => Promise<unknown>;
  updateGeneration: (
    id: number,
    updates: ExerciseGenerationUpdates
  ) => Promise<unknown>;
}

// Only session operations used by this lifecycle are needed. The HTTP route
// owns agent creation and passes the active handle in after initialization.
type GenerationSession = Pick<HarnessAgentSession, "detach" | "destroy">;

function serializableResumeState(state: unknown) {
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- Match the JSON encoding of the persisted checkpoint.
  const serialized: unknown = JSON.parse(JSON.stringify(state));
  return z.record(z.string(), z.unknown()).parse(serialized);
}

// The agent may emit intermediate commentary between tool calls; the summary
// is the last text block it produces.
function summaryText(message: UIMessage) {
  return message.parts.findLast((part) => part.type === "text")?.text ?? "";
}

export function createGenerationLifecycle(
  {
    exerciseId,
    generationId,
    slug,
  }: {
    exerciseId: number;
    generationId: number;
    slug: string;
  },
  dependencies: GenerationDependencies,
  log?: RequestLogger
) {
  // Keep session and heartbeat ownership local to this generation request.
  let session: GenerationSession | null = null;
  let stopped = false;
  async function refreshHeartbeat() {
    try {
      await dependencies.refreshLock(exerciseId, generationId);
    } catch {
      if (!stopped) {
        log?.set({ workspace: { heartbeatFailed: true } });
      }
    }
  }
  const heartbeat = setInterval(() => {
    void refreshHeartbeat();
  }, 60_000);

  function stopHeartbeat() {
    stopped = true;
    clearInterval(heartbeat);
  }

  function parkSession() {
    if (!session) {
      throw exerciseErrors.GENERATION_FAILED();
    }
    const activeSession = session;
    session = null;
    return activeSession.detach();
  }

  async function fail(cancelled = false) {
    stopHeartbeat();
    const failure = cancelled
      ? exerciseErrors.GENERATION_CANCELLED
      : exerciseErrors.GENERATION_FAILED;
    let resumeState: Record<string, unknown> | undefined;
    if (session) {
      try {
        resumeState = serializableResumeState(await parkSession());
      } catch {
        log?.set({ workspace: { resumeStateUnavailable: true } });
      }
    }
    try {
      const updated = await dependencies.updateGeneration(generationId, {
        status: "ERROR",
      });
      if (!updated) {
        log?.set({ workspace: { generationUpdateFailed: true } });
      }
    } finally {
      const released = await dependencies.releaseWorkspace(
        exerciseId,
        generationId,
        {
          ...(resumeState ? { harnessResumeState: resumeState } : {}),
          lastError: failure.code,
        }
      );
      if (!released) {
        log?.set({ workspace: { releaseFailed: true } });
      }
    }
    if (cancelled) {
      log?.set({ errorCode: failure.code, outcome: "cancelled" });
    }
  }

  async function complete(sandbox: Sandbox, responseMessage: UIMessage) {
    log?.set({ stage: "checkpoint" });
    const codeBlobKey = await dependencies.createCheckpoint(sandbox, slug);
    const resumeState = await parkSession();
    log?.set({ stage: "persist_generation" });
    const completedGeneration = await dependencies.updateGeneration(
      generationId,
      {
        codeBlobKey,
        status: "COMPLETED",
        summary: summaryText(responseMessage),
      }
    );
    if (!completedGeneration) {
      throw exerciseErrors.GENERATION_FAILED();
    }
    log?.set({ stage: "release_workspace" });
    const releasedWorkspace = await dependencies.releaseWorkspace(
      exerciseId,
      generationId,
      {
        harnessResumeState: serializableResumeState(resumeState),
        lastError: null,
      }
    );
    if (!releasedWorkspace) {
      throw exerciseErrors.GENERATION_FAILED();
    }
    stopHeartbeat();
    log?.set({ outcome: "completed" });
  }

  async function onEnd(
    sandbox: Sandbox,
    event: {
      isAborted: boolean;
      outcome: { status: string };
      responseMessage: UIMessage;
    }
  ) {
    if (event.isAborted || event.outcome.status !== "completed") {
      await fail(event.isAborted);
      throw event.isAborted
        ? exerciseErrors.GENERATION_CANCELLED()
        : exerciseErrors.GENERATION_FAILED();
    }
    try {
      await complete(sandbox, event.responseMessage);
    } catch (error) {
      await fail();
      throw error;
    }
  }

  return {
    attachSession(activeSession: GenerationSession) {
      session = activeSession;
    },
    async failSetup(cancelled: boolean) {
      stopHeartbeat();
      if (session) {
        const activeSession = session;
        session = null;
        try {
          await activeSession.destroy();
        } catch {
          log?.set({ workspace: { sessionDestroyFailed: true } });
        }
      }
      await fail(cancelled);
    },
    fail,
    onEnd,
  };
}
