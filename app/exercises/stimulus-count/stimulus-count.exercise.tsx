"use client";

import { useEffect, useRef, useState } from "react";
import { NumericPad } from "@/app/exercises/stimulus-count/numeric-pad";
import type {
  Shape,
  Stimulus,
  StimulusCountConfig,
  StimulusCountQuestionResult,
} from "@/app/exercises/stimulus-count/stimulus-count.schema";
import { StimulusGrid } from "@/app/exercises/stimulus-count/stimulus-grid";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

interface StimulusCountExerciseProps {
  config: StimulusCountConfig;
}

interface QuestionState {
  questionStart: number | null;
  stimuli: Stimulus[];
  userAnswer: string;
}

const shapes: Shape[] = ["star", "circle", "square", "triangle"];
const colors = [
  "text-red-500",
  "text-orange-500",
  "text-yellow-500",
  "text-lime-500",
  "text-green-500",
  "text-teal-500",
  "text-blue-500",
  "text-indigo-500",
  "text-pink-500",
];

export function Exercise({ config }: StimulusCountExerciseProps) {
  const { minStimuli, maxStimuli, allowOverlap } = config;

  const { currentQuestionIndex, addResult } = useExerciseExecution();

  const [questionState, setQuestionState] = useState<QuestionState>({
    questionStart: null,
    stimuli: [],
    userAnswer: "",
  });

  const inputRef = useRef<HTMLInputElement>(null);

  // currentQuestionIndex intentionally triggers a reset.
  useEffect(() => {
    const count =
      Math.floor(Math.random() * (maxStimuli - minStimuli + 1)) + minStimuli;
    const newStimuli = Array.from({ length: count }).map((): Stimulus => ({
      color: colors[Math.floor(Math.random() * colors.length)],
      shape: shapes[Math.floor(Math.random() * shapes.length)],
    }));

    // oxlint-disable-next-line react/set-state-in-effect -- Generate a fresh randomized trial after commit without randomizing during render.
    setQuestionState({
      questionStart: Date.now(),
      stimuli: newStimuli,
      userAnswer: "",
    });
  }, [currentQuestionIndex, minStimuli, maxStimuli]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleSubmit() {
    if (!questionState.questionStart) {
      return;
    }

    const numericAnswer = Number.parseInt(questionState.userAnswer, 10);
    if (Number.isNaN(numericAnswer)) {
      return;
    }

    const timeSpent = Date.now() - questionState.questionStart;
    const isCorrect = numericAnswer === questionState.stimuli.length;

    const result: StimulusCountQuestionResult = {
      isCorrect,
      shownStimuli: questionState.stimuli.length,
      timeSpent,
      userAnswer: numericAnswer,
    };

    addResult(result);
  }

  return (
    <div className="flex w-full flex-col items-center gap-6 p-4">
      <div className="flex w-full flex-col items-start justify-center gap-6 md:flex-row">
        <StimulusGrid
          allowOverlap={allowOverlap}
          stimuli={questionState.stimuli}
        />

        <NumericPad
          inputRef={inputRef}
          onChange={(value) =>
            setQuestionState((prev) => ({ ...prev, userAnswer: value }))
          }
          onSubmit={handleSubmit}
          value={questionState.userAnswer}
        />
      </div>
    </div>
  );
}
