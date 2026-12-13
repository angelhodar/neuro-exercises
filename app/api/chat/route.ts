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
import { exerciseAgent } from "@/lib/ai/agents/implementator/agent";
import { createGenerationSummaryStream } from "@/lib/ai/agents/implementator/generation-summary-stream";
import { acquireGenerationWorkspace } from "@/lib/ai/agents/implementator/generation-workspace";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import { getExerciseBySlug } from "@/lib/exercises/catalog";
import { toErrorCause } from "@/lib/logs/error-details";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { errorResponse, withAppRoute } from "@/lib/logs/request";
import { parseJsonBody } from "@/lib/utils/http";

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
  const user = await requireAuth(req.headers);
  const { messages: rawMessages, slug } = await parseJsonBody({
    request: req,
    schema: chatRequestSchema,
    validationError: exerciseErrors.INVALID_GENERATION_REQUEST,
  });
  const validated = await safeValidateUIMessages({
    messages: rawMessages,
  });
  if (!validated.success) {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }
  const { data: messages } = validated;
  const lastMessage = messages.at(-1);
  if (lastMessage?.role !== "user") {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }
  const exercise = await getExerciseBySlug(slug);
  if (!exercise) {
    return errorResponse(exerciseErrors.NOT_FOUND());
  }
  if (!canEditExercise(exercise, user)) {
    return errorResponse(authErrors.FORBIDDEN());
  }
  let modelMessages: ModelMessage[];
  try {
    modelMessages = await convertToModelMessages(messages);
  } catch {
    return errorResponse(exerciseErrors.INVALID_GENERATION_REQUEST());
  }

  const workspace = await acquireGenerationWorkspace(
    exercise,
    user.id,
    messageText(lastMessage),
    req.signal,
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
          const { session, onEnd } = await workspace.prepare();
          const result = await exerciseAgent.stream({
            abortSignal: workspace.signal,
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
            session,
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
                onEnd({
                  ...event,
                  isAborted: event.isAborted || Boolean(event.isCancelled),
                  outcome: streamFailed ? { status: "failed" } : event.outcome,
                }),
              onError: () => exerciseErrors.GENERATION_FAILED.code,
              originalMessages: messages,
              stream: result.stream,
            }).pipeThrough(createGenerationSummaryStream())
          );
        } catch (error) {
          await workspace.fail(req.signal.aborted);
          throw error;
        }
      },
      onError: onStreamError,
    }),
  });
}

export const POST = withAppRoute("exercise.generate", generateExercise);
