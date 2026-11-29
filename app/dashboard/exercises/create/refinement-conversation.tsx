"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { APICallError } from "ai";
import { Brain, ChevronRight, Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { getPendingSiblingBriefs } from "@/lib/ai/refinement/conversation";
import type {
  AskQuestionPart,
  ProposeBriefPart,
  RefinementTextPart,
} from "@/lib/ai/refinement/conversation";
import {
  exerciseRevisionSchema,
  MAX_BRIEF_FEEDBACK_LENGTH,
} from "@/lib/schemas/exercise-refinement";
import {
  useExerciseCreationActions,
  useExerciseCreationState,
} from "./exercise-creation-context";
import { QuestionAnswer, QuestionCard } from "./refinement-question";

function ToolPart({
  part,
  pendingSiblingBriefs,
}: {
  part: AskQuestionPart | ProposeBriefPart;
  pendingSiblingBriefs: ProposeBriefPart[];
}) {
  const { busy, creating } = useExerciseCreationState();
  const { answerQuestion } = useExerciseCreationActions();
  if (part.type === "tool-askUserQuestion") {
    if (part.state === "input-available") {
      return (
        <QuestionCard
          disabled={busy || creating}
          input={part.input}
          onAnswer={(output) => {
            answerQuestion(part.toolCallId, output, pendingSiblingBriefs);
          }}
        />
      );
    }
    if (part.state === "output-available") {
      return (
        <Card className="border-border/60 bg-muted/30" size="sm">
          <CardHeader>
            <CardTitle>{part.input.question}</CardTitle>
          </CardHeader>
          <CardContent>
            <QuestionAnswer answer={part.output} />
          </CardContent>
        </Card>
      );
    }
  }
  if (part.type === "tool-proposeExerciseBrief") {
    if (part.state === "input-available") {
      return null;
    }
    if (part.state === "output-available") {
      return (
        <Message align="end">
          <MessageContent>
            <Bubble align="end" variant="default">
              <BubbleContent>{part.output.feedback}</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      );
    }
  }
  return null;
}

function AssistantPart({
  hasPendingQuestion,
  part,
  pendingSiblingBriefs,
}: {
  hasPendingQuestion: boolean;
  part: AskQuestionPart | ProposeBriefPart | RefinementTextPart;
  pendingSiblingBriefs: ProposeBriefPart[];
}) {
  if (part.type === "text") {
    return part.text.trim() ? (
      <p className="text-sm whitespace-pre-wrap text-muted-foreground">
        {part.text}
      </p>
    ) : null;
  }
  if (part.type === "tool-proposeExerciseBrief" && hasPendingQuestion) {
    return null;
  }
  return <ToolPart part={part} pendingSiblingBriefs={pendingSiblingBriefs} />;
}

function BriefRevisionInput() {
  const { busy, canUseBrief, creating, displayBrief, status } =
    useExerciseCreationState();
  const { reviseBrief, stop } = useExerciseCreationActions();
  const revisionForm = useForm<z.infer<typeof exerciseRevisionSchema>>({
    defaultValues: { feedback: "" },
    resolver: zodResolver(exerciseRevisionSchema),
  });
  function submitRevision() {
    if (!canUseBrief || creating) {
      return Promise.reject(
        new Error("Espera a que termine la operación actual")
      );
    }
    return revisionForm.handleSubmit(
      async ({ feedback }) => {
        await reviseBrief(feedback);
        revisionForm.reset();
      },
      () => {
        throw new Error("Revisa los cambios antes de enviarlos");
      }
    )();
  }

  if (!displayBrief) {
    return null;
  }

  return (
    <div className="shrink-0 border-t p-3">
      <Form {...revisionForm}>
        <PromptInput onSubmit={submitRevision}>
          <PromptInputBody>
            <FormField
              control={revisionForm.control}
              name="feedback"
              render={({ field }) => (
                <FormItem className="w-full">
                  <FormControl>
                    <PromptInputTextarea
                      {...field}
                      aria-label="Cambios en los requisitos"
                      disabled={!canUseBrief || creating}
                      maxLength={MAX_BRIEF_FEEDBACK_LENGTH}
                      name="message"
                      placeholder="Describe qué quieres cambiar en los requisitos..."
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </PromptInputBody>
          <PromptInputFooter>
            <p className="text-xs text-muted-foreground">
              {creating
                ? "Creando el ejercicio con esta especificación."
                : "El documento se actualizará con tu mensaje."}
            </p>
            <PromptInputSubmit
              disabled={creating || !(busy || canUseBrief)}
              onStop={stop}
              status={status}
            />
          </PromptInputFooter>
        </PromptInput>
      </Form>
    </div>
  );
}

export function RefinementConversation() {
  const { busy, creating, error, messages } = useExerciseCreationState();
  const { retryRefinement } = useExerciseCreationActions();

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="gap-5 p-5">
              {messages.map((message) => {
                const latestStepStart = message.parts.findLastIndex(
                  (part) => part.type === "step-start"
                );
                const latestStepParts = message.parts.slice(
                  latestStepStart + 1
                );
                const pendingQuestions = latestStepParts.filter(
                  (part) =>
                    part.type === "tool-askUserQuestion" &&
                    part.state === "input-available"
                );
                const pendingBriefs = latestStepParts.filter(
                  (part) =>
                    part.type === "tool-proposeExerciseBrief" &&
                    part.state === "input-available"
                );
                return (
                  <MessageScrollerItem
                    className="flex flex-col gap-5"
                    key={message.id}
                    messageId={message.id}
                  >
                    {message.role === "user" ? (
                      <Message align="end">
                        <MessageContent>
                          <Bubble align="end" variant="default">
                            <BubbleContent>
                              {message.parts
                                .filter((part) => part.type === "text")
                                .map((part) => part.text)
                                .join("")}
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    ) : null}
                    {message.role === "assistant"
                      ? message.parts.map((part, index) => {
                          if (part.type === "reasoning" && part.text.trim()) {
                            return (
                              // The SDK appends parts in order and does not expose reasoning IDs.
                              <details
                                className="group rounded-lg border px-3 py-2 text-sm text-muted-foreground"
                                key={`reasoning-${index}`}
                              >
                                <summary className="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
                                  <Brain
                                    aria-hidden="true"
                                    className="size-4 shrink-0"
                                  />
                                  Razonamiento
                                  <ChevronRight
                                    aria-hidden="true"
                                    className="ml-auto size-4 shrink-0 group-open:rotate-90"
                                  />
                                </summary>
                                <p className="mt-2 whitespace-pre-wrap">
                                  {part.text.trim()}
                                </p>
                              </details>
                            );
                          }
                          if (
                            part.type === "text" ||
                            part.type === "tool-askUserQuestion" ||
                            part.type === "tool-proposeExerciseBrief"
                          ) {
                            return (
                              <AssistantPart
                                hasPendingQuestion={pendingQuestions.length > 0}
                                key={
                                  part.type === "text"
                                    ? part.text
                                    : part.toolCallId
                                }
                                part={part}
                                pendingSiblingBriefs={getPendingSiblingBriefs(
                                  part,
                                  pendingBriefs
                                )}
                              />
                            );
                          }
                          return null;
                        })
                      : null}
                  </MessageScrollerItem>
                );
              })}
              {busy ? (
                <MessageScrollerItem messageId="streaming-status">
                  <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-blue-800">
                    <Loader2 className="size-4 animate-spin" />
                    Revisando los requisitos...
                  </div>
                </MessageScrollerItem>
              ) : null}
              {error ? (
                <MessageScrollerItem messageId="error">
                  <div
                    className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                    role="alert"
                  >
                    <span>
                      {APICallError.isInstance(error) &&
                      error.statusCode === 409
                        ? "El borrador cambió en otra pestaña. Recarga para continuar."
                        : "No se pudo completar la revisión. Inténtalo de nuevo."}
                    </span>
                    <Button
                      disabled={busy || creating}
                      onClick={retryRefinement}
                      size="sm"
                      variant="outline"
                    >
                      Reintentar
                    </Button>
                  </div>
                </MessageScrollerItem>
              ) : null}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <BriefRevisionInput />
    </div>
  );
}
