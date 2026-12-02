"use client";

import { Check, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  COLUMN_KEYS,
  COLUMN_LABELS,
  getRandomGroups,
} from "@/app/exercises/word-matching/word-groups-dataset";
import type { WordGroup } from "@/app/exercises/word-matching/word-groups-dataset";
import type {
  MatchAttempt,
  WordMatchingConfig,
  WordMatchingQuestionResult,
} from "@/app/exercises/word-matching/word-matching.schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

// Vibrant card colors for matched groups
const MATCH_COLORS = [
  {
    bg: "bg-emerald-100",
    border: "border-emerald-400",
    text: "text-emerald-800",
  },
  { bg: "bg-blue-100", border: "border-blue-400", text: "text-blue-800" },
  {
    bg: "bg-purple-100",
    border: "border-purple-400",
    text: "text-purple-800",
  },
  { bg: "bg-amber-100", border: "border-amber-400", text: "text-amber-800" },
  { bg: "bg-pink-100", border: "border-pink-400", text: "text-pink-800" },
  { bg: "bg-cyan-100", border: "border-cyan-400", text: "text-cyan-800" },
];

// Column header colors
const COLUMN_HEADER_COLORS = [
  "bg-emerald-500 text-white",
  "bg-blue-500 text-white",
  "bg-purple-500 text-white",
  "bg-amber-500 text-white",
];

// Unmatched card colors per column
const COLUMN_CARD_COLORS = [
  {
    bg: "bg-emerald-50",
    border: "border-emerald-200",
    selected: "bg-emerald-500 text-white border-emerald-600",
    text: "text-emerald-900",
  },
  {
    bg: "bg-blue-50",
    border: "border-blue-200",
    selected: "bg-blue-500 text-white border-blue-600",
    text: "text-blue-900",
  },
  {
    bg: "bg-purple-50",
    border: "border-purple-200",
    selected: "bg-purple-500 text-white border-purple-600",
    text: "text-purple-900",
  },
  {
    bg: "bg-amber-50",
    border: "border-amber-200",
    selected: "bg-amber-500 text-white border-amber-600",
    text: "text-amber-900",
  },
];

interface WordMatchingExerciseProps {
  config: WordMatchingConfig;
}

interface QuestionState {
  /** The column index the user must pick next (sequential flow: 0 → 1 → 2 → ...) */
  currentStep: number;
  feedbackState: "none" | "correct" | "incorrect";
  groups: WordGroup[];
  incorrectAttempts: number;
  matchAttempts: MatchAttempt[];
  matchedCount: number;
  matchedWords: Map<string, number>;
  // Phrase input state
  pendingPhraseGroup: WordGroup | null;
  phraseInput: string;
  phrases: { expected: string; entered: string }[];
  selections: (number | null)[];
  shuffledColumns: string[][];
  totalAttempts: number;
}

function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function Exercise({ config }: WordMatchingExerciseProps) {
  const { groupsPerRound, numberOfColumns, requirePhrase } = config;
  const { currentQuestionIndex, addResult } = useExerciseExecution();

  const activeKeys = COLUMN_KEYS.slice(0, numberOfColumns);

  const questionStartTime = useRef<number | null>(null);
  const feedbackTimeout = useRef<NodeJS.Timeout | null>(null);
  const phraseInputRef = useRef<HTMLInputElement>(null);

  const [questionState, setQuestionState] = useState<QuestionState>({
    currentStep: 0,
    feedbackState: "none",
    groups: [],
    incorrectAttempts: 0,
    matchAttempts: [],
    matchedCount: 0,
    matchedWords: new Map(),
    pendingPhraseGroup: null,
    phraseInput: "",
    phrases: [],
    selections: Array.from({ length: numberOfColumns }, () => null),
    shuffledColumns: [],
    totalAttempts: 0,
  });

  // Setup question when round changes
  // currentQuestionIndex intentionally triggers a reset.
  useEffect(() => {
    clearTimeout(feedbackTimeout.current ?? undefined);
    feedbackTimeout.current = null;

    const groups = getRandomGroups(groupsPerRound);
    const roundKeys = COLUMN_KEYS.slice(0, numberOfColumns);
    const shuffledColumns = roundKeys.map((key) =>
      shuffleArray(groups.map((g) => g[key]))
    );

    questionStartTime.current = performance.now();
    // oxlint-disable-next-line react/set-state-in-effect -- Generate fresh randomized columns after commit without randomizing during render.
    setQuestionState({
      currentStep: 0,
      feedbackState: "none",
      groups,
      incorrectAttempts: 0,
      matchAttempts: [],
      matchedCount: 0,
      matchedWords: new Map(),
      pendingPhraseGroup: null,
      phraseInput: "",
      phrases: [],
      selections: Array.from({ length: numberOfColumns }, () => null),
      shuffledColumns,
      totalAttempts: 0,
    });

    return () => {
      clearTimeout(feedbackTimeout.current ?? undefined);
    };
  }, [currentQuestionIndex, groupsPerRound, numberOfColumns]);

  function completeRound(
    state: QuestionState,
    newMatchedCount: number,
    newTotalAttempts: number,
    now: number
  ) {
    const timeSpent = Math.max(
      0,
      Math.round(now - (questionStartTime.current ?? now))
    );
    const result: WordMatchingQuestionResult = {
      correctMatches: newMatchedCount,
      expectedGroups: state.groups,
      incorrectAttempts: state.incorrectAttempts,
      matchAttempts: state.matchAttempts,
      phrases: state.phrases.length > 0 ? state.phrases : undefined,
      timeSpent,
      totalAttempts: newTotalAttempts,
    };
    setTimeout(() => addResult(result), 400);
  }

  function clearFeedbackAfterDelay() {
    clearTimeout(feedbackTimeout.current ?? undefined);
    feedbackTimeout.current = setTimeout(() => {
      setQuestionState((prev) => ({ ...prev, feedbackState: "none" }));
    }, 600);
  }

  function handleCorrectMatch(
    newMatchedWords: Map<string, number>,
    newMatchedCount: number,
    newTotalAttempts: number,
    matchedGroup: WordGroup,
    attempt: MatchAttempt,
    now: number
  ) {
    const emptySelections = Array.from({ length: numberOfColumns }, () => null);

    if (requirePhrase) {
      setQuestionState((prev) => ({
        ...prev,
        currentStep: 0,
        feedbackState: "correct",
        matchAttempts: [...prev.matchAttempts, attempt],
        matchedCount: newMatchedCount,
        matchedWords: newMatchedWords,
        pendingPhraseGroup: matchedGroup,
        phraseInput: "",
        selections: emptySelections,
        totalAttempts: newTotalAttempts,
      }));

      clearTimeout(feedbackTimeout.current ?? undefined);
      feedbackTimeout.current = setTimeout(() => {
        setQuestionState((prev) => ({ ...prev, feedbackState: "none" }));
        phraseInputRef.current?.focus();
      }, 600);
    } else {
      const newAttempts = [...questionState.matchAttempts, attempt];

      setQuestionState((prev) => ({
        ...prev,
        currentStep: 0,
        feedbackState: "correct",
        matchAttempts: newAttempts,
        matchedCount: newMatchedCount,
        matchedWords: newMatchedWords,
        selections: emptySelections,
        totalAttempts: newTotalAttempts,
      }));

      clearFeedbackAfterDelay();

      if (newMatchedCount === questionState.groups.length) {
        const stateForResult = {
          ...questionState,
          matchAttempts: newAttempts,
        };
        completeRound(stateForResult, newMatchedCount, newTotalAttempts, now);
      }
    }
  }

  function tryMatch(selections: (number | null)[], now: number) {
    if (!selections.every((selection) => selection !== null)) {
      return;
    }

    const selectedWords = selections.map(
      (idx, colIdx) => questionState.shuffledColumns[colIdx][idx]
    );

    const groupIdx = questionState.groups.findIndex((g) =>
      activeKeys.every((key, i) => g[key] === selectedWords[i])
    );

    const attempt: MatchAttempt = {
      isCorrect: groupIdx !== -1,
      words: selectedWords,
    };

    if (groupIdx === -1) {
      setQuestionState((prev) => ({
        ...prev,
        // Reset back to the first column.
        currentStep: 0,
        feedbackState: "incorrect",
        incorrectAttempts: prev.incorrectAttempts + 1,
        matchAttempts: [...prev.matchAttempts, attempt],
        selections: Array.from({ length: numberOfColumns }, () => null),
        totalAttempts: prev.totalAttempts + 1,
      }));

      clearFeedbackAfterDelay();
    } else {
      const colorIdx = questionState.matchedCount;
      const newMatchedWords = new Map(questionState.matchedWords);
      for (const word of selectedWords) {
        newMatchedWords.set(word, colorIdx);
      }

      handleCorrectMatch(
        newMatchedWords,
        questionState.matchedCount + 1,
        questionState.totalAttempts + 1,
        questionState.groups[groupIdx],
        attempt,
        now
      );
    }
  }

  function handleSelect(columnIndex: number, wordIndex: number, now: number) {
    const word = questionState.shuffledColumns[columnIndex][wordIndex];
    if (questionState.matchedWords.has(word)) {
      return;
    }
    if (questionState.pendingPhraseGroup) {
      return;
    }
    // Only allow selecting from the current step column
    if (columnIndex !== questionState.currentStep) {
      return;
    }

    const newSelections = [...questionState.selections];
    // Toggle: deselect if clicking the same word
    if (newSelections[columnIndex] === wordIndex) {
      newSelections[columnIndex] = null;
      setQuestionState((prev) => ({ ...prev, selections: newSelections }));
      return;
    }

    newSelections[columnIndex] = wordIndex;
    const nextStep = questionState.currentStep + 1;

    // If all columns have a selection, try the match
    if (nextStep >= numberOfColumns) {
      setQuestionState((prev) => ({
        ...prev,
        currentStep: nextStep,
        selections: newSelections,
      }));
      tryMatch(newSelections, now);
    } else {
      // Advance to next column
      setQuestionState((prev) => ({
        ...prev,
        currentStep: nextStep,
        selections: newSelections,
      }));
    }
  }

  function handlePhraseSubmit(now: number) {
    if (!questionState.pendingPhraseGroup) {
      return;
    }

    const group = questionState.pendingPhraseGroup;
    const expectedWords = activeKeys.map((key) => group[key]);
    const expected = expectedWords.join(" ");
    const entered = questionState.phraseInput.trim();

    const newPhrases = [...questionState.phrases, { entered, expected }];

    const newState: Partial<QuestionState> = {
      pendingPhraseGroup: null,
      phraseInput: "",
      phrases: newPhrases,
    };

    setQuestionState((prev) => ({ ...prev, ...newState }));

    if (questionState.matchedCount === questionState.groups.length) {
      const updatedState = { ...questionState, phrases: newPhrases };
      completeRound(
        updatedState,
        questionState.matchedCount,
        questionState.totalAttempts,
        now
      );
    }
  }

  function handlePhraseKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handlePhraseSubmit(e.timeStamp);
    }
  }

  // The highlighted column is the one the user needs to pick next
  const { currentStep } = questionState;

  const GRID_COLS_MAP: Record<number, string> = {
    2: "grid-cols-2",
    3: "grid-cols-3",
    4: "grid-cols-4",
  };
  const gridColsClass = GRID_COLS_MAP[numberOfColumns] ?? "grid-cols-3";

  return (
    <div className="flex w-full max-w-5xl flex-col items-center gap-4 p-4">
      {/* Column headers */}
      <div className={`grid w-full gap-3 ${gridColsClass}`}>
        {activeKeys.map((key, colIdx) => {
          const isHighlighted = colIdx === currentStep;

          return (
            <div
              className={`rounded-xl px-4 py-2.5 text-center text-base font-bold tracking-wide transition-opacity duration-300 ${COLUMN_HEADER_COLORS[colIdx]} ${isHighlighted ? "opacity-100" : "opacity-30"}`}
              key={key}
            >
              {COLUMN_LABELS[key]}
            </div>
          );
        })}
      </div>

      {/* Word grid */}
      <div className={`grid w-full gap-3 ${gridColsClass}`}>
        {activeKeys.map((key, colIdx) => {
          const columnWords = questionState.shuffledColumns[colIdx] ?? [];
          const isHighlighted = colIdx === currentStep;
          const colors = COLUMN_CARD_COLORS[colIdx];

          return (
            <div
              className={`flex flex-col gap-2 transition-opacity duration-300 ${isHighlighted ? "opacity-100" : "opacity-30"}`}
              key={key}
            >
              {columnWords.map((word, idx) => {
                const isMatched = questionState.matchedWords.has(word);
                const colorIdx = questionState.matchedWords.get(word);
                const isSelected = questionState.selections[colIdx] === idx;
                const matchColor = isMatched
                  ? MATCH_COLORS[colorIdx ?? 0]
                  : null;

                let cardStyle: string;
                if (isMatched) {
                  cardStyle = `${matchColor?.bg} ${matchColor?.border} ${matchColor?.text} opacity-40`;
                } else if (isSelected) {
                  cardStyle = `${colors.selected} scale-[1.03] shadow-md`;
                } else {
                  cardStyle = `${colors.bg} ${colors.border} ${colors.text} hover:scale-[1.02] hover:shadow-sm`;
                }

                return (
                  <button
                    className={`w-full rounded-xl border-2 px-4 py-3.5 text-lg font-semibold transition-all duration-200 ${cardStyle}`}
                    disabled={isMatched || !!questionState.pendingPhraseGroup}
                    key={word}
                    onClick={(event) =>
                      handleSelect(colIdx, idx, event.timeStamp)
                    }
                    type="button"
                  >
                    <span className="flex items-center justify-center gap-2">
                      {isMatched && <Check className="h-5 w-5" />}
                      {word}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Phrase input area */}
      {!!questionState.pendingPhraseGroup && (
        <div className="w-full max-w-2xl rounded-xl border-2 border-indigo-200 bg-indigo-50 p-4">
          <p className="mb-3 text-center text-base font-medium text-indigo-900">
            Escribe una frase combinando las palabras:{" "}
            <span className="font-bold">
              {activeKeys
                .map((key) => questionState.pendingPhraseGroup?.[key])
                .join(", ")}
            </span>
          </p>
          <div className="flex gap-2">
            <Input
              className="flex-1 border-indigo-300 bg-white text-base"
              onChange={(e) =>
                setQuestionState((prev) => ({
                  ...prev,
                  phraseInput: e.target.value,
                }))
              }
              onKeyDown={handlePhraseKeyDown}
              placeholder="Escribe tu frase aquí..."
              ref={phraseInputRef}
              value={questionState.phraseInput}
            />
            <Button
              disabled={!questionState.phraseInput.trim()}
              onClick={(event) => handlePhraseSubmit(event.timeStamp)}
              size="lg"
            >
              <Send className="mr-2 h-4 w-4" />
              Enviar
            </Button>
          </div>
        </div>
      )}

      {/* Feedback */}
      {questionState.feedbackState !== "none" && (
        <div
          className={`rounded-xl px-6 py-3 text-base font-semibold ${
            questionState.feedbackState === "correct"
              ? "bg-green-100 text-green-800"
              : "bg-red-100 text-red-800"
          }`}
        >
          {questionState.feedbackState === "correct"
            ? "¡Correcto!"
            : "Incorrecto, intenta de nuevo"}
        </div>
      )}

      {/* Progress */}
      <p className="text-base font-medium text-muted-foreground">
        {questionState.matchedCount} / {questionState.groups.length} grupos
        emparejados
      </p>
    </div>
  );
}
