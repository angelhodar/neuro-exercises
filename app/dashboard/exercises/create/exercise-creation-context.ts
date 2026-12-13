"use client";

import type { ChatStatus } from "ai";
import { createContext, use } from "react";
import type { getRefinementState } from "@/app/dashboard/exercises/create/refinement-view-state";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { AskUserQuestionOutput } from "@/lib/ai/agents/refiner/tools/ask-user-question";

export type ExerciseCreationState = ReturnType<typeof getRefinementState> & {
  creating: boolean;
  creationError: string | null;
  error?: string;
  messages: ExerciseRefinementMessage[];
  status: ChatStatus;
};

export interface ExerciseCreationActions {
  answerQuestion: (toolCallId: string, answer: AskUserQuestionOutput) => void;
  handleCreate: () => Promise<void>;
  retryRefinement: () => Promise<void>;
  reviseBrief: (feedback: string) => Promise<void>;
  stop: () => Promise<void>;
}

export const ExerciseCreationStateContext =
  createContext<ExerciseCreationState | null>(null);
export const ExerciseCreationActionsContext =
  createContext<ExerciseCreationActions | null>(null);

export function useExerciseCreationState() {
  const state = use(ExerciseCreationStateContext);
  if (!state) {
    throw new Error(
      "Exercise creation components require an ExerciseCreationProvider"
    );
  }
  return state;
}

export function useExerciseCreationActions() {
  const actions = use(ExerciseCreationActionsContext);
  if (!actions) {
    throw new Error(
      "Exercise creation components require an ExerciseCreationProvider"
    );
  }
  return actions;
}
