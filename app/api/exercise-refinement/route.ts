import {
  consumeStream,
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  validateUIMessages,
} from "ai";
import {
  createExerciseRefinementAgent,
  exerciseRefinementTools,
} from "@/lib/ai/agents/refiner/agent";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import {
  applyRefinementAction,
  getDraftStep,
} from "@/lib/ai/agents/refiner/brief-approval";
import { requireAuth } from "@/lib/auth/require-auth";
import { exerciseErrors } from "@/lib/errors/catalog";
import {
  findRequirementDraft,
  saveRequirementDraft,
} from "@/lib/exercises/requirement-drafts";
import { toErrorCause } from "@/lib/logs/error-details";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { errorResponse, withAppRoute } from "@/lib/logs/request";
import { refinementRequestSchema } from "@/lib/schemas/exercise-refinement";
import { parseJsonBody } from "@/lib/utils/http";

async function refineExercise(request: Request) {
  const log = getRequestLogger();
  const user = await requireAuth(request.headers);
  const { draftId, action, revision } = await parseJsonBody({
    request,
    schema: refinementRequestSchema,
    validationError: exerciseErrors.INVALID_REFINEMENT_REQUEST,
  });
  const draft = await findRequirementDraft(draftId, user.id);
  if (!draft) {
    return errorResponse(exerciseErrors.DRAFT_NOT_FOUND());
  }
  if (draft.revision !== revision || draft.createdExerciseId) {
    return errorResponse(exerciseErrors.DRAFT_CONFLICT());
  }
  const messages = applyRefinementAction(draft.messages, action);
  if (!messages) {
    return errorResponse(exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }
  log.set({ draft: { id: draft.id }, stage: "save_turn" });
  const version = { creatorId: user.id, draftId, revision };
  const saved = await saveRequirementDraft(version, messages);
  const headers = { "x-draft-revision": String(saved) };
  log.set({ draft: { revision: saved }, stage: "generate" });
  let streamFailed = false;

  function onStreamError(error: unknown) {
    const failure = exerciseErrors.DRAFT_CONFLICT.is(error)
      ? error
      : exerciseErrors.REFINEMENT_FAILED({ cause: toErrorCause(error) });
    if (request.signal.aborted) {
      log.set({ outcome: "cancelled" });
      return failure.code;
    }
    return recordFailure(failure, log).error.code;
  }

  const stream = createUIMessageStream({
    onError: onStreamError,
    execute: async ({ writer }) => {
      function acknowledge(value: number) {
        writer.write({
          type: "data-draft-revision",
          data: value,
          transient: true,
        });
        log.set({ outcome: "completed" });
      }
      if (getDraftStep(messages).type === "question") {
        // Save answers individually even if a model asked multiple questions.
        acknowledge(saved);
        return;
      }
      const response = await createAgentUIStream({
        abortSignal: request.signal,
        agent: createExerciseRefinementAgent(),
        generateMessageId: crypto.randomUUID.bind(crypto),
        messageMetadata: ({ part }) => {
          if (part.type === "error") {
            streamFailed = true;
          }
        },
        onError: () => exerciseErrors.REFINEMENT_FAILED.code,
        onEnd: async ({
          messages: completedMessages,
          isAborted,
          isCancelled,
          outcome,
        }) => {
          if (isAborted || isCancelled || request.signal.aborted) {
            log.set({ outcome: "cancelled" });
            return;
          }
          // The SDK can send an error chunk followed by a finish chunk.
          if (streamFailed || outcome.status !== "completed") {
            onStreamError(
              outcome.status === "failed" ? outcome.error : undefined
            );
            return;
          }
          log.set({ stage: "save_response" });
          const completed = await validateUIMessages<ExerciseRefinementMessage>(
            {
              messages: completedMessages,
              tools: exerciseRefinementTools,
            }
          );
          if (getDraftStep(completed).type === "interrupted") {
            // A text-only answer gives the author nothing to act on. Keep the
            // submitted turn as the retry point instead of saving a dead end.
            throw exerciseErrors.REFINEMENT_FAILED();
          }
          acknowledge(
            await saveRequirementDraft(
              { ...version, revision: saved },
              completed
            )
          );
        },
        uiMessages: messages,
      });
      writer.merge(response);
    },
  });
  return createUIMessageStreamResponse({
    consumeSseStream: consumeStream,
    headers,
    stream,
  });
}

export const POST = withAppRoute("exercise.refine", refineExercise);
