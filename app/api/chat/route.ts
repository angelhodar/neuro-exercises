import type { HarnessAgentResumeSessionState } from "@ai-sdk/harness/agent";
import { createVercelSandbox } from "@ai-sdk/sandbox-vercel";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  toUIMessageStream,
} from "ai";
import type { ModelMessage, UIMessage } from "ai";
import { z } from "zod";
import { getExerciseWorkspaceSandbox } from "@/lib/ai/agents/common/exercise-workspace";
import {
  claimExerciseWorkspace,
  getOrCreateExerciseWorkspace,
  refreshExerciseWorkspaceLock,
  releaseExerciseWorkspace,
} from "@/lib/ai/agents/common/workspace-repository";
import { exerciseAgent } from "@/lib/ai/agents/implementator/agent";
import { createExerciseCheckpoint } from "@/lib/ai/agents/implementator/exercise-checkpoint";
import { createGenerationLifecycle } from "@/lib/ai/agents/implementator/generation-lifecycle";
import { createGenerationSummaryStream } from "@/lib/ai/agents/implementator/generation-summary-stream";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { getAuthSession } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import { getExerciseBySlug } from "@/lib/exercises/catalog";
import {
  createExerciseGeneration,
  getExerciseGenerations,
  updateExerciseGeneration,
} from "@/lib/exercises/generations";
import { toErrorCause } from "@/lib/logs/error-details";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { errorResponse, withAppRoute } from "@/lib/logs/request";

function messageText(message: UIMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

const chatRequestSchema = z.object({
  messages: z.array(z.unknown()),
  slug: z.string(),
});

async function generateExercise(req: Request) {
  const log = getRequestLogger();
  const session = await getAuthSession(req.headers);
  if (!session?.user) {
    return errorResponse(authErrors.SESSION_REQUIRED());
  }
  const body = chatRequestSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }
  const validated = await safeValidateUIMessages({
    messages: body.data.messages,
  });
  if (!validated.success) {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }
  const { data: messages } = validated;
  const lastMessage = messages.at(-1);
  if (lastMessage?.role !== "user") {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }
  const exercise = await getExerciseBySlug(body.data.slug);
  if (!exercise) {
    return errorResponse(exerciseErrors.NOT_FOUND());
  }
  if (!canEditExercise(exercise, session.user)) {
    return errorResponse(authErrors.FORBIDDEN());
  }
  log.set({ exerciseId: exercise.id, stage: "load_generations" });
  const generations = await getExerciseGenerations(exercise.id);
  if (generations.length === 0) {
    return errorResponse(exerciseErrors.GENERATION_MISSING());
  }

  let modelMessages: ModelMessage[];
  try {
    modelMessages = await convertToModelMessages(messages);
  } catch {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }

  // Fail before creating a generation or resuming foreign/legacy session state.
  log.set({ stage: "check_workspace" });
  try {
    await getOrCreateExerciseWorkspace(exercise.id);
  } catch (error) {
    return errorResponse(
      exerciseErrors.WORKSPACE_UNAVAILABLE({ cause: toErrorCause(error) })
    );
  }

  let generation = generations.at(-1);
  const lastStatus = generation?.status;
  let createdForRequest = false;
  if (lastStatus === "COMPLETED" || lastStatus === "ERROR") {
    generation =
      (await createExerciseGeneration({
        exerciseId: exercise.id,
        prompt: messageText(lastMessage),
        status: "GENERATING",
      })) ?? undefined;
    createdForRequest = true;
  }
  if (!generation) {
    return errorResponse(exerciseErrors.GENERATION_FAILED());
  }
  const activeGeneration = generation;
  log.set({ generationId: activeGeneration.id, stage: "claim_workspace" });
  const workspace = await claimExerciseWorkspace(
    exercise.id,
    activeGeneration.id
  );
  if (!workspace) {
    if (createdForRequest) {
      await updateExerciseGeneration(activeGeneration.id, { status: "ERROR" });
    }
    return errorResponse(exerciseErrors.GENERATION_BUSY());
  }
  const startedGeneration = await updateExerciseGeneration(
    activeGeneration.id,
    { status: "GENERATING" }
  );
  if (!startedGeneration) {
    await releaseExerciseWorkspace(exercise.id, activeGeneration.id, {
      lastError: exerciseErrors.GENERATION_FAILED.code,
    });
    return errorResponse(exerciseErrors.GENERATION_FAILED());
  }
  const latestCheckpoint = generations.findLast(
    (item) => item.status === "COMPLETED" && item.codeBlobKey
  );
  const lifecycle = createGenerationLifecycle(
    {
      exerciseId: exercise.id,
      generationId: activeGeneration.id,
      slug: exercise.slug,
    },
    {
      createCheckpoint: createExerciseCheckpoint,
      refreshLock: refreshExerciseWorkspaceLock,
      releaseWorkspace: releaseExerciseWorkspace,
      updateGeneration: updateExerciseGeneration,
    },
    log
  );

  function onStreamError(error: unknown) {
    if (req.signal.aborted || log.getContext().outcome === "cancelled") {
      log.set({
        errorCode: exerciseErrors.GENERATION_CANCELLED.code,
        outcome: "cancelled",
      });
      return exerciseErrors.GENERATION_CANCELLED.code;
    }
    const failure = exerciseErrors.SNAPSHOT_LOOKUP_FAILED.is(error)
      ? error
      : exerciseErrors.GENERATION_FAILED({ cause: toErrorCause(error) });
    return recordFailure(failure, log).error.code;
  }

  return createUIMessageStreamResponse({
    consumeSseStream: consumeStream,
    stream: createUIMessageStream({
      execute: async ({ writer }) => {
        try {
          log.set({ stage: "prepare_session" });
          const sandbox = await getExerciseWorkspaceSandbox({
            checkpointBlobKey: latestCheckpoint?.codeBlobKey ?? null,
            exercise,
          });
          // oxlint-disable-next-line typescript/no-deprecated -- This adapter borrows the existing sandbox; the native wrapper takes ownership of its lifecycle.
          const sandboxSession = await createVercelSandbox({
            sandbox,
          }).createSession({ sessionId: workspace.harnessSessionId });
          const harnessSession = await exerciseAgent.createSession({
            ...(workspace.harnessResumeState
              ? {
                  resumeFrom:
                    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The harness writes this opaque JSON state and validates it when resuming.
                    workspace.harnessResumeState as HarnessAgentResumeSessionState,
                }
              : {}),
            sandboxSession,
            sessionId: workspace.harnessSessionId,
          });
          lifecycle.attachSession(harnessSession);
          log.set({ stage: "generate" });
          const result = await exerciseAgent.stream({
            abortSignal: req.signal,
            messages: modelMessages,
            onEnd: ({ finishReason, model, steps, usage }) => {
              log.set({
                ai: {
                  finishReason,
                  inputTokens: usage.inputTokens,
                  model: model.modelId,
                  outputTokens: usage.outputTokens,
                  provider: model.provider,
                  steps: steps.length,
                  totalTokens: usage.totalTokens,
                },
              });
            },
            options: { slug: exercise.slug },
            session: harnessSession,
          });
          let streamFailed = false;
          writer.merge(
            toUIMessageStream({
              messageMetadata: ({ part }) => {
                if (part.type === "error") {
                  streamFailed = true;
                }
              },
              onEnd: (event) =>
                lifecycle.onEnd(sandbox, {
                  ...event,
                  isAborted:
                    event.isAborted ||
                    Boolean(event.isCancelled) ||
                    req.signal.aborted,
                  outcome: streamFailed ? { status: "failed" } : event.outcome,
                }),
              onError: () => exerciseErrors.GENERATION_FAILED.code,
              originalMessages: messages,
              stream: result.stream,
            }).pipeThrough(createGenerationSummaryStream())
          );
        } catch (error) {
          await lifecycle.failSetup(req.signal.aborted);
          throw error;
        }
      },
      onError: onStreamError,
    }),
  });
}

export const POST = withAppRoute("exercise.generate", generateExercise);
