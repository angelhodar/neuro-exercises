"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  ColorSequenceConfig,
  ColorSequenceQuestionResult,
} from "@/app/exercises/color-sequence/color-sequence.schema";
import { Button } from "@/components/ui/button";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

interface ColorSequenceExerciseProps {
  config: ColorSequenceConfig;
}

interface CellProps {
  colorClass: string;
  disabled: boolean;
  isHighlighted: boolean;
  label: string;
  onClick: () => void;
}

interface QuestionState {
  highlightedIndex: number | null;
  isPlaying: boolean;
  isWaitingNext: boolean;
  targetSequence: number[] | null;
  userSequence: number[];
}

function ColorCell({
  colorClass,
  onClick,
  isHighlighted,
  disabled,
  label,
}: CellProps) {
  return (
    <button
      aria-label={label}
      className={`relative aspect-square w-full rounded-md transition-transform active:scale-95 ${colorClass} ${
        isHighlighted
          ? "ring-0 outline outline-4 outline-offset-[-4px] outline-black"
          : ""
      }`}
      data-highlighted={isHighlighted ? "true" : undefined}
      disabled={disabled}
      onClick={onClick}
      type="button"
    />
  );
}

export function Exercise({ config }: ColorSequenceExerciseProps) {
  const { numCells, sequenceLength, highlightInterval } = config;

  const { currentQuestionIndex, addResult } = useExerciseExecution();

  // Ref to track timeouts for cleanup
  const timeoutsRef = useRef<NodeJS.Timeout[]>([]);

  // Colores disponibles (Tailwind)
  const availableColorClasses = [
    "bg-red-500",
    "bg-orange-500",
    "bg-yellow-500",
    "bg-lime-500",
    "bg-green-500",
    "bg-teal-500",
    "bg-cyan-500",
    "bg-sky-500",
    "bg-blue-500",
    "bg-indigo-500",
    "bg-violet-500",
    "bg-pink-500",
  ];

  const colors = availableColorClasses.slice(0, numCells);

  // Estado interno agrupado
  const [questionState, setQuestionState] = useState<QuestionState>({
    highlightedIndex: null,
    isPlaying: false,
    isWaitingNext: false,
    targetSequence: null,
    userSequence: [],
  });

  // Maneja el clic del usuario
  function handleCellClick(index: number) {
    if (questionState.isPlaying || !questionState.targetSequence) {
      return;
    }

    const newSeq = [...questionState.userSequence, index];
    setQuestionState((prev) => ({ ...prev, userSequence: newSeq }));

    if (newSeq.length >= sequenceLength) {
      const isCorrect = newSeq.every(
        (val, i) => val === questionState.targetSequence?.[i]
      );
      const result: ColorSequenceQuestionResult = {
        isCorrect,
        targetSequence: questionState.targetSequence,
        userSequence: newSeq,
      };

      // Dar un pequeño tiempo antes de la siguiente pregunta
      setQuestionState((prev) => ({ ...prev, isWaitingNext: true }));
      setTimeout(() => {
        addResult(result);
        setQuestionState((prev) => ({ ...prev, isWaitingNext: false }));
      }, 300);
    }
  }

  // Resetea la respuesta actual del usuario
  function resetCurrentAnswer() {
    if (questionState.isPlaying || questionState.isWaitingNext) {
      return;
    }
    setQuestionState((prev) => ({ ...prev, userSequence: [] }));
  }

  // Efecto para iniciar pregunta al cambiar de pregunta
  // currentQuestionIndex intentionally triggers a reset.
  useEffect(() => {
    // Clear previous timeouts
    for (const t of timeoutsRef.current) {
      clearTimeout(t);
    }
    timeoutsRef.current = [];

    // Generate sequence
    const seq: number[] = [];
    for (let i = 0; i < sequenceLength; i += 1) {
      seq.push(Math.floor(Math.random() * numCells));
    }

    // oxlint-disable-next-line react/set-state-in-effect -- Publish the random sequence before the playback timers begin.
    setQuestionState((prev) => ({
      ...prev,
      isPlaying: true,
      targetSequence: seq,
      userSequence: [],
    }));

    // Play the sequence
    const newTimeouts: NodeJS.Timeout[] = [];
    const highlightDuration = Math.max(200, highlightInterval / 2);

    for (const [i, cellIndex] of seq.entries()) {
      newTimeouts.push(
        setTimeout(() => {
          setQuestionState((prev) => ({
            ...prev,
            highlightedIndex: cellIndex,
          }));
        }, i * highlightInterval),
        setTimeout(
          () => {
            setQuestionState((prev) => ({ ...prev, highlightedIndex: null }));
          },
          i * highlightInterval + highlightDuration
        )
      );
    }

    newTimeouts.push(
      setTimeout(() => {
        setQuestionState((prev) => ({ ...prev, isPlaying: false }));
      }, seq.length * highlightInterval)
    );

    timeoutsRef.current = newTimeouts;

    return () => {
      for (const t of timeoutsRef.current) {
        clearTimeout(t);
      }
      timeoutsRef.current = [];
    };
  }, [currentQuestionIndex, numCells, sequenceLength, highlightInterval]);

  // Calcular disposicion de cuadricula
  const columns = Math.ceil(Math.sqrt(numCells));

  return (
    <div className="flex w-full flex-col items-center gap-6 p-6">
      {/* Cells grid */}
      <div
        className="grid w-full max-w-2xl gap-4"
        style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
      >
        {colors.map((colorClass, idx) => (
          <ColorCell
            colorClass={colorClass}
            disabled={questionState.isPlaying || questionState.isWaitingNext}
            isHighlighted={idx === questionState.highlightedIndex}
            key={colorClass}
            label={`Celda ${idx + 1}`}
            onClick={() => handleCellClick(idx)}
          />
        ))}
      </div>

      {/* Feedback de seleccion del usuario */}
      <div className="mt-4 flex items-center gap-3">
        <div className="flex gap-2">
          {Array.from({ length: sequenceLength }, (_, n) => n).map(
            (slotIndex) => {
              const selectedIdx = questionState.userSequence[slotIndex];
              const colorClass =
                selectedIdx === undefined
                  ? "bg-gray-300 dark:bg-gray-700"
                  : colors[selectedIdx];
              return (
                <div
                  className={`h-8 w-8 rounded-sm ${colorClass}`}
                  key={`slot-${slotIndex}`}
                />
              );
            }
          )}
        </div>

        {/* Boton para resetear respuesta actual */}
        {questionState.userSequence.length > 0 && (
          <Button
            className="h-8 w-8 rounded-sm"
            disabled={questionState.isPlaying || questionState.isWaitingNext}
            onClick={resetCurrentAnswer}
            size="icon"
            type="button"
            variant="outline"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
