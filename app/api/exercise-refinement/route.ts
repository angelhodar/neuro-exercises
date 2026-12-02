import {
  consumeStream,
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  validateUIMessages,
} from "ai";
import type { RequestLogger } from "evlog";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  createLoggedRefinementAgent,
  exerciseRefinementAgent,
} from "@/lib/ai/agents/refiner/agent";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { getAuthSession } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import { errorResponse, recordFailure, withAppRoute } from "@/lib/evlog";
import {
  findRequirementDraft,
  saveRequirementDraftResponse,
  saveRequirementDraftTurn,
} from "@/lib/exercises/requirement-drafts";

const MAX_REFINEMENT_PAYLOAD_LENGTH = 250_000;
const MAX_TEXT_PART_LENGTH = 5000;
const requestSchema = z.object({
  draftId: z.uuid(),
  messages: z.array(z.unknown()),
  revision: z.number().int().min(0),
});

async function refineExercise(request: Request, log: RequestLogger) {
  const session = await getAuthSession(request.headers, log);
  if (!session?.user) {
    return errorResponse(log, authErrors.SESSION_REQUIRED());
  }
  const { user } = session;
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return errorResponse(log, exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }
  const { draftId, revision } = body.data;
  if (
    JSON.stringify(body.data.messages).length > MAX_REFINEMENT_PAYLOAD_LENGTH
  ) {
    return errorResponse(log, exerciseErrors.REFINEMENT_TOO_LARGE());
  }
  const validated = await safeValidateUIMessages<ExerciseRefinementMessage>({
    messages: body.data.messages,
    tools: exerciseRefinementAgent.tools,
  });
  if (!validated.success) {
    return errorResponse(log, exerciseErrors.INVALID_REFINEMENT_REQUEST());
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
    return errorResponse(log, exerciseErrors.INVALID_REFINEMENT_REQUEST());
  }

  const draft = await findRequirementDraft(draftId, user.id);
  if (!draft) {
    return errorResponse(log, exerciseErrors.DRAFT_NOT_FOUND());
  }
  log.set({ draft: { id: draft.id }, stage: "save_turn" });
  const saved = await saveRequirementDraftTurn({
    creatorId: user.id,
    id: draftId,
    messages,
    revision,
  });
  if (!saved) {
    return errorResponse(log, exerciseErrors.DRAFT_CONFLICT());
  }
  const headers = { "x-draft-revision": String(saved.revision) };
  log.set({ draft: { revision: saved.revision }, stage: "generate" });
  let streamFailed = false;

  function onStreamError(error: unknown) {
    const failure = exerciseErrors.DRAFT_CONFLICT.is(error)
      ? error
      : exerciseErrors.REFINEMENT_FAILED();
    if (request.signal.aborted) {
      log.set({ outcome: "cancelled" });
      return failure.code;
    }
    return recordFailure(log, failure).error.code;
  }

  try {
    const stream = await createAgentUIStream({
      abortSignal: request.signal,
      agent: createLoggedRefinementAgent(log),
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
            tools: exerciseRefinementAgent.tools,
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
    return errorResponse(log, exerciseErrors.REFINEMENT_FAILED(), headers);
  }
}

export const POST = withAppRoute(
  "/api/exercise-refinement",
  "exercise.refine",
  refineExercise
);
