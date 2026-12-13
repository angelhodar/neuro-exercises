import type { HarnessAgentSession } from "@ai-sdk/harness/agent";
import type { Sandbox } from "@vercel/sandbox";
import type { UIMessage } from "ai";
import type { RequestLogger } from "evlog";
import { z } from "zod";
import type { GenerationResult } from "@/lib/ai/agents/common/workspace-repository";
import { exerciseErrors } from "@/lib/errors/catalog";

interface GenerationDependencies {
  createCheckpoint: (
    sandbox: Sandbox,
    slug: string,
    signal: AbortSignal
  ) => Promise<string>;
  refreshLock: (
    exerciseId: number,
    generationId: number
  ) => Promise<{ id: number } | null>;
  releaseWorkspace: (
    exerciseId: number,
    generationId: number,
    result: GenerationResult
  ) => Promise<unknown>;
}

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
    requestSignal,
    slug,
  }: {
    exerciseId: number;
    generationId: number;
    requestSignal?: AbortSignal;
    slug: string;
  },
  dependencies: GenerationDependencies,
  log?: RequestLogger
) {
  // Keep session and heartbeat ownership local to this generation request.
  const lease = new AbortController();
  const signal = requestSignal
    ? AbortSignal.any([requestSignal, lease.signal])
    : lease.signal;
  let session: GenerationSession | null = null;
  let stopped = false;
  async function refreshHeartbeat() {
    try {
      const owner = await dependencies.refreshLock(exerciseId, generationId);
      if (!owner && !stopped) {
        stopHeartbeat();
        log?.set({ workspace: { lockLost: true } });
        lease.abort(exerciseErrors.GENERATION_FAILED());
      }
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
    if (session) {
      const activeSession = session;
      session = null;
      try {
        await activeSession.destroy();
      } catch {
        log?.set({ workspace: { sessionDestroyFailed: true } });
      }
    }
    if (lease.signal.aborted) {
      return;
    }
    const released = await dependencies.releaseWorkspace(
      exerciseId,
      generationId,
      {
        lastError: failure.code,
        status: "ERROR",
      }
    );
    if (!released) {
      log?.set({ workspace: { releaseFailed: true } });
    }
    if (cancelled) {
      log?.set({ errorCode: failure.code, outcome: "cancelled" });
    }
  }

  async function complete(sandbox: Sandbox, responseMessage: UIMessage) {
    log?.set({ stage: "checkpoint" });
    const codeBlobKey = await dependencies.createCheckpoint(
      sandbox,
      slug,
      signal
    );
    signal.throwIfAborted();
    const resumeState = await parkSession();
    signal.throwIfAborted();
    log?.set({ stage: "persist_generation" });
    const releasedWorkspace = await dependencies.releaseWorkspace(
      exerciseId,
      generationId,
      {
        codeBlobKey,
        harnessResumeState: serializableResumeState(resumeState),
        status: "COMPLETED",
        summary: summaryText(responseMessage),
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
    if (
      signal.aborted ||
      event.isAborted ||
      event.outcome.status !== "completed"
    ) {
      const cancelled =
        !lease.signal.aborted && (event.isAborted || signal.aborted);
      await fail(cancelled);
      throw cancelled
        ? exerciseErrors.GENERATION_CANCELLED()
        : exerciseErrors.GENERATION_FAILED();
    }
    try {
      await complete(sandbox, event.responseMessage);
    } catch (error) {
      await fail(requestSignal?.aborted);
      throw error;
    }
  }

  return {
    attachSession(activeSession: GenerationSession) {
      session = activeSession;
    },
    fail,
    onEnd,
    signal,
  };
}
