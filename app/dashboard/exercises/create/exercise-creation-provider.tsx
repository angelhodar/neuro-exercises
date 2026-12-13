"use client";

import { useChat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ReactNode } from "react";
import { approveRequirementDraft } from "@/app/actions/exercises";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { applyRefinementAction } from "@/lib/ai/agents/refiner/brief-approval";
import { getErrorMessage, readResponseErrorCode } from "@/lib/errors/messages";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";
import {
  ExerciseCreationActionsContext,
  ExerciseCreationStateContext,
} from "./exercise-creation-context";
import type { ExerciseCreationActions } from "./exercise-creation-context";
import { getRefinementState } from "./refinement-view-state";

interface RequirementDraft {
  id: string;
  messages: ExerciseRefinementMessage[];
  revision: number;
}

export function ExerciseCreationProvider({
  draft,
  children,
}: {
  draft: RequirementDraft;
  children: ReactNode;
}) {
  const router = useRouter();
  const revision = useRef(draft.revision);
  const pending = useRef(false);
  const retry = useRef<RefinementAction>({ type: "continue" });
  const acknowledged = useRef(false);
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState<string>();
  const [interrupted, setInterrupted] = useState(false);
  const { error, messages, sendMessage, setMessages, status, stop } =
    useChat<ExerciseRefinementMessage>({
      id: draft.id,
      messages: draft.messages,
      // oxlint-disable-next-line react/refs -- The transport reads the response only when a request runs.
      transport: new DefaultChatTransport({
        api: "/api/exercise-refinement",
        prepareSendMessagesRequest: ({ body }) => ({ body: body ?? {} }),
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          const saved = response.headers.get("x-draft-revision");
          if (saved !== null) {
            // The answer is durable even if generation stops or fails.
            revision.current = Number(saved);
            retry.current = { type: "continue" };
          }
          return response;
        },
      }),
      onData: (part) => {
        if (
          part.type === "data-draft-revision" &&
          typeof part.data === "number"
        ) {
          revision.current = part.data;
          acknowledged.current = true;
        }
      },
    });
  const code = APICallError.isInstance(error)
    ? readResponseErrorCode(error.responseBody)
    : error?.message;
  const view = getRefinementState({
    messages,
    status,
    creating,
    hasError: Boolean(error) || interrupted,
    conflict:
      code === "exercise.DRAFT_CONFLICT" ||
      creationError === "exercise.DRAFT_CONFLICT",
    missing: code === "exercise.DRAFT_NOT_FOUND",
  });

  async function submit(action: RefinementAction) {
    if (pending.current) {
      return;
    }
    const submitted = applyRefinementAction(messages, action);
    if (!submitted) {
      return;
    }
    pending.current = true;
    acknowledged.current = false;
    retry.current = action;
    setInterrupted(false);
    setCreationError(undefined);
    const before = revision.current;
    setMessages(submitted);
    try {
      await sendMessage(undefined, {
        body: { draftId: draft.id, revision: before, action },
      });
    } finally {
      // Discard any partial assistant output. Only a committed response can
      // offer a question or enable approval, including after a dropped stream.
      if (!acknowledged.current) {
        setMessages(revision.current === before ? messages : submitted);
        setInterrupted(true);
      }
      pending.current = false;
    }
  }

  const start = useEffectEvent(() => submit({ type: "continue" }));
  useEffect(() => {
    // Only the tab that just submitted the idea starts the paid request.
    // Visiting or reloading a draft always waits for an explicit action.
    try {
      if (sessionStorage.getItem("start-refinement") !== draft.id) {
        return;
      }
      sessionStorage.removeItem("start-refinement");
    } catch {
      return;
    }
    if (draft.revision === 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- Consume the one-shot handoff from the idea form.
      void start();
    }
  }, [draft.id, draft.revision]);

  async function handleCreate() {
    if (!view.canUseBrief || pending.current) {
      return;
    }
    pending.current = true;
    setCreating(true);
    setCreationError(undefined);
    try {
      const result = await approveRequirementDraft({
        draftId: draft.id,
        revision: revision.current,
      });
      if (result.ok) {
        router.replace(`/dashboard/exercises/${result.data.slug}`);
        return;
      }
      setCreationError(result.error.code);
    } catch {
      setCreationError("exercise.CREATE_FAILED");
    }
    pending.current = false;
    setCreating(false);
  }

  const actions: ExerciseCreationActions = {
    answerQuestion: (toolCallId, answer) => {
      void submit({ type: "answer", toolCallId, answer });
    },
    handleCreate,
    retryRefinement: () => submit(retry.current),
    reviseBrief: (feedback) => submit({ type: "revise", feedback }),
    stop,
  };
  const state = {
    ...view,
    creating,
    messages,
    status,
    creationError:
      creationError && view.type !== "conflict"
        ? getErrorMessage(creationError)
        : null,
    error:
      view.type === "error"
        ? getErrorMessage(code, "exercise.REFINEMENT_FAILED")
        : undefined,
  };
  return (
    <ExerciseCreationStateContext value={state}>
      <ExerciseCreationActionsContext value={actions}>
        {children}
      </ExerciseCreationActionsContext>
    </ExerciseCreationStateContext>
  );
}
