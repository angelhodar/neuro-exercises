import {
  consumeStream,
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  validateUIMessages,
} from "ai";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  createExerciseRefinementAgent,
  exerciseRefinementTools,
} from "@/lib/ai/agents/refiner/agent";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { getAuthSession } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import {
  findRequirementDraft,
  saveRequirementDraftResponse,
  saveRequirementDraftTurn,
} from "@/lib/exercises/requirement-drafts";
import { toErrorCause } from "@/lib/logs/error-details";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { errorResponse, withAppRoute } from "@/lib/logs/request";

const MAX_REFINEMENT_PAYLOAD_LENGTH = 250_000;
const MAX_TEXT_PART_LENGTH = 5000;
const requestSchema = z.object({
  draftId: z.uuid(),
  messages: z.array(z.unknown()),
  revision: z.number().int().min(0),
});

async function refineExercise(request: Request) {
  const log = getRequestLogger();
  const session = await getAuthSession(request.headers);
  if (!session?.user) {
    return errorResponse(authErrors.SESSION_REQUIRED());
  }
  const { user } = session;
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return errorResponse(exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }
  const { draftId, revision } = body.data;
  if (
    JSON.stringify(body.data.messages).length > MAX_REFINEMENT_PAYLOAD_LENGTH
  ) {
    return errorResponse(exerciseErrors.REFINEMENT_TOO_LARGE());
  }
  const validated = await safeValidateUIMessages<ExerciseRefinementMessage>({
    messages: body.data.messages,
    tools: exerciseRefinementTools,
  });
  if (!validated.success) {
    return errorResponse(exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }
  const { data: messages } = validated;

  const hasInvalidContent = messages.some((message) =>
    message.parts.some(
      (part) =>
        part.type === "file" ||
        (part.type === "text" && part.text.length > MAX_TEXT_PART_LENGTH)
    )
  );
  if (hasInvalidContent) {
    return errorResponse(exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }

  const draft = await findRequirementDraft(draftId, user.id);
  if (!draft) {
    return errorResponse(exerciseErrors.DRAFT_NOT_FOUND());
  }
  log.set({ draft: { id: draft.id }, stage: "save_turn" });
  const saved = await saveRequirementDraftTurn({
    creatorId: user.id,
    id: draftId,
    messages,
    revision,
  });
  if (!saved) {
    return errorResponse(exerciseErrors.DRAFT_CONFLICT());
  }
  const headers = { "x-draft-revision": String(saved.revision) };
  log.set({ draft: { revision: saved.revision }, stage: "generate" });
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

  try {
    const stream = await createAgentUIStream({
      abortSignal: request.signal,
      agent: createExerciseRefinementAgent(),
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
        await saveRequirementDraftResponse({
          creatorId: user.id,
          id: draftId,
          messages: await validateUIMessages<ExerciseRefinementMessage>({
            messages: completedMessages,
            tools: exerciseRefinementTools,
          }),
          revision: saved.revision,
        });
        log.set({ outcome: "completed" });
      },
      uiMessages: messages,
    });
    return createUIMessageStreamResponse({
      consumeSseStream: consumeStream,
      headers,
      // Converts a failure in the inner stream's persistence callback to an SSE error.
      stream: createUIMessageStream({
        execute: ({ writer }) => writer.merge(stream),
        onError: onStreamError,
      }),
    });
  } catch (error) {
    unstable_rethrow(error);
    // The turn was saved before stream setup, so even this error needs the revision.
    return errorResponse(
      exerciseErrors.REFINEMENT_FAILED({ cause: toErrorCause(error) }),
      headers
    );
  }
}

export const POST = withAppRoute("exercise.refine", refineExercise);
