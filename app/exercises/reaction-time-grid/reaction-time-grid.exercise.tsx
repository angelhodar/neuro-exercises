"use client";

import { useEffect, useRef, useState } from "react";
import { Cell } from "@/app/exercises/reaction-time-grid/cell";
import type {
  ReactionTimeGridConfig,
  ReactionTimeQuestionResult,
} from "@/app/exercises/reaction-time-grid/reaction-time-grid.schema";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

interface ReactionTimeGridProps {
  config: ReactionTimeGridConfig;
}

interface QuestionState {
  pendingResult: ReactionTimeQuestionResult | null;
  reactionTimes: number[];
  selectedCells: number[];
  startTime: number | null;
  targetCells: number[] | null;
}

export function Exercise({ config }: ReactionTimeGridProps) {
  const { currentQuestionIndex } = useExerciseExecution();
  const { gridSize, delayMin, delayMax, cells, cellDisplayDuration } = config;

  return (
    <ReactionTimeTrial
      config={config}
      key={`${currentQuestionIndex}:${gridSize}:${delayMin}:${delayMax}:${cells}:${cellDisplayDuration}`}
    />
  );
}

function ReactionTimeTrial({ config }: ReactionTimeGridProps) {
  const { gridSize, delayMin, delayMax, cells, cellDisplayDuration } = config;
  const { addResult } = useExerciseExecution();
  const resultSubmitted = useRef(false);

  const autoCompleteTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [questionState, setQuestionState] = useState<QuestionState>({
    pendingResult: null,
    reactionTimes: [],
    selectedCells: [],
    startTime: null,
    targetCells: null,
  });

  // Generate grid cells as simple indices
  const totalCellsCount = gridSize * gridSize;
  const gridCells = Array.from(
    { length: totalCellsCount },
    (_, index) => index
  );

  // Complete current question manually by user action
  function completeCurrentQuestion(
    selectedCells: number[],
    reactionTimes: number[]
  ) {
    // Clear auto-complete timeout
    clearTimeout(autoCompleteTimeoutRef.current ?? undefined);
    autoCompleteTimeoutRef.current = null;

    setQuestionState((currentState) => {
      if (!currentState.targetCells) {
        return currentState;
      }

      const result: ReactionTimeQuestionResult = {
        reactionTimes,
        selectedCells,
        targetCells: currentState.targetCells,
      };

      return {
        ...currentState,
        pendingResult: result,
        reactionTimes: [],
        selectedCells: [],
        startTime: null,
        targetCells: null,
      };
    });
  }

  // Process pending results
  useEffect(() => {
    if (questionState.pendingResult && !resultSubmitted.current) {
      resultSubmitted.current = true;
      addResult(questionState.pendingResult);
    }
  }, [questionState.pendingResult, addResult]);

  // Handle cell click
  function handleCellClick(cellIndex: number) {
    if (!questionState.targetCells) {
      return;
    }

    const endTime = Date.now();
    const reactionTime = questionState.startTime
      ? endTime - questionState.startTime
      : 0;

    // Add to selected cells and reaction times
    const updatedSelectedCells = [...questionState.selectedCells, cellIndex];
    const updatedReactionTimes = [...questionState.reactionTimes, reactionTime];

    setQuestionState((prev) => ({
      ...prev,
      reactionTimes: updatedReactionTimes,
      selectedCells: updatedSelectedCells,
    }));

    // If we've selected enough cells or all target cells, submit the result
    if (updatedSelectedCells.length >= questionState.targetCells.length) {
      completeCurrentQuestion(updatedSelectedCells, updatedReactionTimes);
    }
  }

  useEffect(() => {
    // Random delay before showing the target
    const delay = Math.floor(Math.random() * (delayMax - delayMin) + delayMin);

    // Generate grid cell indices inline
    const totalCells = gridSize * gridSize;
    const cellIndices = Array.from({ length: totalCells }, (_, i) => i);

    const delayTimeout = setTimeout(() => {
      // Select random cells to be the targets
      const shuffled = cellIndices.toSorted(() => 0.5 - Math.random());
      const newTargets = shuffled.slice(0, cells);
      const startTime = Date.now();

      // Set up the auto-complete timeout
      autoCompleteTimeoutRef.current = setTimeout(() => {
        // Auto-complete logic inlined
        setQuestionState((currentState) => {
          if (!currentState.targetCells) {
            return currentState;
          }

          const result: ReactionTimeQuestionResult = {
            reactionTimes: currentState.reactionTimes,
            selectedCells: currentState.selectedCells,
            targetCells: currentState.targetCells,
          };

          return {
            ...currentState,
            pendingResult: result,
            reactionTimes: [],
            selectedCells: [],
            startTime: null,
            targetCells: null,
          };
        });
      }, cellDisplayDuration);

      setQuestionState((prev) => ({
        ...prev,
        pendingResult: null,
        startTime,
        targetCells: newTargets,
      }));
    }, delay);

    return () => {
      clearTimeout(delayTimeout);
      clearTimeout(autoCompleteTimeoutRef.current ?? undefined);
      autoCompleteTimeoutRef.current = null;
    };
  }, [gridSize, delayMin, delayMax, cells, cellDisplayDuration]);

  // Check if a cell is a target
  function isTargetCell(cellIndex: number) {
    if (!questionState.targetCells) {
      return false;
    }
    return questionState.targetCells.includes(cellIndex);
  }

  // Check if a cell has been selected
  function isSelectedCell(cellIndex: number) {
    return questionState.selectedCells.includes(cellIndex);
  }

  return (
    <div className="flex aspect-square h-full max-h-[min(calc(100%-2rem),calc(100vw-6rem))] w-full max-w-[min(calc(100%-2rem),calc(100vh-6rem))] items-center justify-center">
      <div
        className="grid h-full w-full gap-1 p-2 sm:gap-2 md:gap-3"
        style={{
          gridTemplateColumns: `repeat(${gridSize}, 1fr)`,
          gridTemplateRows: `repeat(${gridSize}, 1fr)`,
        }}
      >
        {gridCells.map((cellIndex) => (
          <Cell
            disabled={!questionState.targetCells || isSelectedCell(cellIndex)}
            isSelected={isSelectedCell(cellIndex)}
            isTarget={isTargetCell(cellIndex)}
            key={cellIndex}
            onClick={() => handleCellClick(cellIndex)}
          />
        ))}
      </div>
    </div>
  );
}
