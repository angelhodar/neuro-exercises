"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import type { ChatAddToolOutputFunction } from "ai";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  createExercise,
  createRequirementDraft,
} from "@/app/actions/exercises";
import {
  ExerciseCreationActionsContext,
  ExerciseCreationStateContext,
} from "@/app/dashboard/exercises/create/exercise-creation-context";
import type {
  ExerciseCreationActions,
  ExerciseCreationState,
} from "@/app/dashboard/exercises/create/exercise-creation-context";
import {
  shouldContinueRefinement,
  withoutUnfinishedStep,
} from "@/app/dashboard/exercises/create/refinement-chat";
import {
  getRefinementState,
  getRequirementsStatus,
} from "@/app/dashboard/exercises/create/refinement-view-state";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { ProposeBriefPart } from "@/lib/ai/agents/refiner/brief-approval";
import type { AskUserQuestionOutput } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { getErrorMessage } from "@/lib/errors/messages";
import { exerciseRevisionSchema } from "@/lib/schemas/exercise-refinement";
import type { ExerciseIdeaSchema } from "@/lib/schemas/exercises";

export interface RequirementDraft {
  id: string;
  messages: ExerciseRefinementMessage[];
  revision: number;
}

export function ExerciseCreationProvider({
  initialDraft,
  children,
}: {
  initialDraft?: RequirementDraft;
  children: ReactNode;
}) {
  const router = useRouter();
  const [started, setStarted] = useState(Boolean(initialDraft));
  const draftId = useRef(initialDraft?.id);
  const draftRevision = useRef(initialDraft?.revision ?? 0);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  // This synchronous guard prevents a second action before React renders.
  const creationInProgress = useRef<boolean>(false);

  const {
    addToolOutput,
    error,
    messages,
    sendMessage,
    setMessages,
    status,
    stop,
  } = useChat<ExerciseRefinementMessage>({
    messages: initialDraft?.messages,
    sendAutomaticallyWhen: shouldContinueRefinement,
    // oxlint-disable-next-line react/refs -- The transport invokes these callbacks on requests, not during construction.
    transport: new DefaultChatTransport({
      api: "/api/exercise-refinement",
      body: () => ({
        draftId: draftId.current,
        revision: draftRevision.current,
      }),
      credentials: "include",
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        const revision = response.headers.get("x-draft-revision");
        if (revision !== null) {
          draftRevision.current = Number(revision);
        }
        return response;
      },
    }),
  });

  const busy = status === "submitted" || status === "streaming";
  const { approvableBrief, displayBrief, hasPendingQuestion, canUseBrief } =
    getRefinementState({
      creating,
      hasError: Boolean(error),
      messages,
      status,
    });
  const requirementsStatus = getRequirementsStatus({
    busy,
    canUseBrief,
    creating,
    hasPendingQuestion,
  });

  const addRefinementToolOutput: ChatAddToolOutputFunction<
    ExerciseRefinementMessage
  > = async (options) => {
    if (creationInProgress.current) {
      return;
    }
    await addToolOutput(options);
  };

  function answerQuestion(
    toolCallId: string,
    output: AskUserQuestionOutput,
    siblingBriefs: ProposeBriefPart[]
  ) {
    addRefinementToolOutput({ output, tool: "askUserQuestion", toolCallId });
    // Submit sibling outputs without awaiting automatic continuation between them.
    for (const brief of siblingBriefs) {
      addRefinementToolOutput({
        output: {
          accepted: false,
          feedback:
            "Reformula la propuesta incorporando las respuestas pendientes.",
        },
        tool: "proposeExerciseBrief",
        toolCallId: brief.toolCallId,
      });
    }
  }

  async function startRefinement(values: ExerciseIdeaSchema) {
    setDraftError(null);
    try {
      const result = await createRequirementDraft(values.prompt);
      if (!result.ok) {
        setDraftError(getErrorMessage(result.error.code));
        return;
      }
      const draft = result.data;
      draftId.current = draft.id;
      draftRevision.current = 0;
      const url = new URL(window.location.href);
      url.searchParams.set("draft", draft.id);
      window.history.replaceState(null, "", url);
      setStarted(true);
    } catch {
      setDraftError("No se pudo guardar el borrador. Inténtalo de nuevo.");
      return;
    }
    await sendMessage({ text: values.prompt });
  }

  async function handleCreate() {
    if (!(canUseBrief && approvableBrief) || creationInProgress.current) {
      return;
    }
    const { brief } = approvableBrief.input;
    creationInProgress.current = true;
    setCreating(true);
    setCreationError(null);
    try {
      const result = await createExercise({
        brief,
        draftId: draftId.current,
        draftRevision: draftRevision.current,
      });
      if (!result.ok) {
        creationInProgress.current = false;
        setCreationError(getErrorMessage(result.error.code));
        setCreating(false);
        return;
      }
      router.push(`/dashboard/exercises/${result.data.slug}`);
    } catch {
      creationInProgress.current = false;
      setCreationError(getErrorMessage("exercise.CREATE_FAILED"));
      setCreating(false);
    }
  }

  function retryRefinement() {
    if (creationInProgress.current) {
      return Promise.resolve();
    }
    setMessages(withoutUnfinishedStep);
    return sendMessage();
  }

  async function reviseBrief(feedback: string) {
    if (!(canUseBrief && approvableBrief) || creationInProgress.current) {
      throw new Error("La propuesta todavía no está lista para editarse");
    }
    const input = exerciseRevisionSchema.parse({ feedback });
    setCreationError(null);
    await addRefinementToolOutput({
      output: { accepted: false, feedback: input.feedback },
      tool: "proposeExerciseBrief",
      toolCallId: approvableBrief.toolCallId,
    });
  }

  function showDrafts() {
    setStarted(false);
    setMessages([]);
    router.refresh();
  }

  const state: ExerciseCreationState = {
    busy,
    canUseBrief,
    creating,
    creationError,
    displayBrief,
    draftError,
    error,
    messages,
    needsContinuation:
      !(busy || error || creating) &&
      (messages.at(-1)?.role === "user" ||
        shouldContinueRefinement({ messages })),
    requirementsStatus,
    started,
    status,
  };
  const actions: ExerciseCreationActions = {
    answerQuestion,
    handleCreate,
    retryRefinement,
    reviseBrief,
    showDrafts,
    startRefinement,
    stop,
  };

  return (
    <ExerciseCreationStateContext value={state}>
      <ExerciseCreationActionsContext value={actions}>
        {children}
      </ExerciseCreationActionsContext>
    </ExerciseCreationStateContext>
  );
}
