"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { PropsWithChildren } from "react";
import { toast } from "sonner";
import { saveExerciseResults } from "@/app/actions/links";
import type { Exercise } from "@/lib/db/schema";
import { getErrorMessage } from "@/lib/errors/messages";
import type { BaseExerciseConfig } from "@/lib/schemas/base-schemas";

export type ExerciseState = "ready" | "executing" | "paused" | "finished";

export type ExerciseExecutionContext = BaseExerciseConfig & {
  exercise: Exercise;
  currentQuestionIndex: number;
  exerciseState: ExerciseState;
  waitingForNextQuestionTrigger: boolean;
  addResult: (result: object) => void;
  nextQuestion: () => Promise<void>;
  finishExercise: () => Promise<void>;
  resetExercise: () => void;
  startExercise: () => void;
};

const ExerciseContext = createContext<ExerciseExecutionContext | null>(null);

type ExerciseProviderProps = BaseExerciseConfig &
  PropsWithChildren & { exercise: Exercise };

export function ExerciseProvider({
  children,
  exercise,
  ...config
}: ExerciseProviderProps) {
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [exerciseState, setExerciseState] = useState<ExerciseState>("ready");
  const [waitingForNextQuestionTrigger, setWaitingForNextQuestionTrigger] =
    useState(false);
  const results = useRef<object[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(
    () => () => {
      clearTimeout(timerRef.current ?? undefined);
      timerRef.current = null;
    },
    []
  );

  const searchParams = useSearchParams();
  const router = useRouter();

  async function nextQuestion() {
    setWaitingForNextQuestionTrigger(false);
    if ("endConditionType" in config) {
      if (config.endConditionType === "questions") {
        if (currentQuestionIndex < (config.totalQuestions ?? 1) - 1) {
          setCurrentQuestionIndex((prev) => prev + 1);
        } else {
          await finishExercise();
        }
      } else if (config.endConditionType === "time") {
        setCurrentQuestionIndex((prev) => prev + 1);
      }
    }
  }

  function addResult(result: object) {
    results.current.push(result);
    if (config.automaticNextQuestion) {
      void nextQuestion();
    } else {
      setWaitingForNextQuestionTrigger(true);
    }
  }

  async function finishExercise() {
    clearTimeout(timerRef.current ?? undefined);
    timerRef.current = null;

    const linkId = searchParams.get("linkId");
    const itemId = searchParams.get("itemId");

    if (linkId && itemId && results.current.length > 0) {
      try {
        const numericLinkId = Number.parseInt(linkId, 10);
        const numericItemId = Number.parseInt(itemId, 10);

        const result = await saveExerciseResults(
          numericLinkId,
          numericItemId,
          results.current
        );
        if (!result.ok) {
          toast.error(getErrorMessage(result.error.code));
          return;
        }

        setExerciseState("finished");

        router.push(
          `/exercises/${exercise.slug}/results?linkId=${linkId}&itemId=${itemId}`
        );
      } catch {
        toast.error("Error subiendo resultados");
      }
    } else {
      setExerciseState("finished");

      const resultsParams = new URLSearchParams();

      resultsParams.set("results", JSON.stringify(results.current));
      resultsParams.set("config", JSON.stringify(config));

      router.push(
        `/exercises/${exercise.slug}/results?${resultsParams.toString()}`
      );
    }
  }

  function startExercise() {
    setExerciseState("executing");
    if (
      "endConditionType" in config &&
      config.endConditionType === "time" &&
      config.timeLimitSeconds &&
      !timerRef.current
    ) {
      timerRef.current = setTimeout(() => {
        void finishExercise();
      }, config.timeLimitSeconds * 1000);
    }
  }

  function resetExercise() {
    setCurrentQuestionIndex(0);
    setExerciseState("ready");
    results.current = [];
    clearTimeout(timerRef.current ?? undefined);
    timerRef.current = null;
  }

  const contextValue: ExerciseExecutionContext = {
    addResult,
    currentQuestionIndex,
    exercise,
    exerciseState,
    finishExercise,
    nextQuestion,
    resetExercise,
    startExercise,
    waitingForNextQuestionTrigger,
    ...config,
  };

  return (
    <ExerciseContext.Provider value={contextValue}>
      {children}
    </ExerciseContext.Provider>
  );
}

export function useExerciseExecution() {
  const context = useContext(ExerciseContext);

  if (!context) {
    throw new Error(
      "useExerciseExecution must be used within ExerciseProvider"
    );
  }

  return context;
}
