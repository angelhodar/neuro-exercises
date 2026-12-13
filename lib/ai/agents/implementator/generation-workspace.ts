import type { HarnessAgentResumeSessionState } from "@ai-sdk/harness/agent";
import { createVercelSandbox } from "@ai-sdk/sandbox-vercel";
import { metric } from "@vercel/functions";
import type { RequestLogger } from "evlog";
import { getExerciseWorkspaceSandbox } from "@/lib/ai/agents/common/exercise-workspace";
import {
  claimExerciseWorkspace,
  refreshExerciseWorkspaceLock,
  releaseExerciseWorkspace,
} from "@/lib/ai/agents/common/workspace-repository";
import { exerciseAgent } from "@/lib/ai/agents/implementator/agent";
import { createExerciseCheckpoint } from "@/lib/ai/agents/implementator/exercise-checkpoint";
import { createGenerationLifecycle } from "@/lib/ai/agents/implementator/generation-lifecycle";
import type { Exercise } from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import { authorizeExercise } from "@/lib/exercises/generations";
import { toErrorCause } from "@/lib/logs/error-details";

export async function acquireGenerationWorkspace(
  exercise: Exercise,
  userId: string,
  prompt: string,
  requestSignal: AbortSignal,
  log: RequestLogger
) {
  const { id: exerciseId, slug } = exercise;
  log.set({ exerciseId, stage: "claim_workspace" });
  const claim = await claimExerciseWorkspace(exerciseId, userId, prompt).catch(
    (error: unknown) => {
      if (exerciseErrors.is(error)) {
        throw error;
      }
      throw exerciseErrors.WORKSPACE_UNAVAILABLE({
        cause: toErrorCause(error),
      });
    }
  );
  const {
    generationId,
    harnessSessionId: sessionId,
    harnessResumeState,
  } = claim;
  log.set({ generationId });
  const lifecycle = createGenerationLifecycle(
    { exerciseId, generationId, requestSignal, slug },
    {
      createCheckpoint: createExerciseCheckpoint,
      refreshLock: refreshExerciseWorkspaceLock,
      async releaseWorkspace(id, generation, result) {
        if (result.status === "COMPLETED") {
          await authorizeExercise(id);
        }
        return await releaseExerciseWorkspace(id, generation, result);
      },
    },
    log
  );
  const { signal } = lifecycle;

  // Acquire before sending headers, but keep remote setup inside the stream.
  async function prepare() {
    log.set({ stage: "prepare_session" });
    const started = performance.now();
    const tags = {
      mode: claim.recover ? "recovered" : "unknown",
      outcome: "failed",
    };
    try {
      signal.throwIfAborted();
      const { mode, sandbox } = await getExerciseWorkspaceSandbox(
        claim,
        slug,
        signal
      );
      signal.throwIfAborted();
      tags.mode = mode;
      // oxlint-disable-next-line typescript/no-deprecated -- Borrow the persistent sandbox rather than transferring ownership to the session.
      const sandboxSession = await createVercelSandbox({
        sandbox,
      }).createSession({ abortSignal: signal, sessionId });
      const session = await exerciseAgent.createSession({
        abortSignal: signal,
        ...(mode === "reused" && harnessResumeState
          ? {
              // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The harness validates its opaque persisted state.
              resumeFrom: harnessResumeState as HarnessAgentResumeSessionState,
            }
          : {}),
        sandboxSession,
        sessionId,
      });
      lifecycle.attachSession(session);
      signal.throwIfAborted();
      tags.outcome = "completed";
      log.set({ stage: "generate", workspace: { mode } });
      return {
        onEnd: lifecycle.onEnd.bind(null, sandbox),
        session,
      };
    } finally {
      metric("exercise.workspace.prepare.count", 1, tags);
      metric(
        "exercise.workspace.prepare.duration_ms",
        performance.now() - started,
        tags
      );
    }
  }

  return { fail: lifecycle.fail, prepare, signal };
}
