"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getWordsBySyllableCount } from "@/app/exercises/syllables/spanish-words-dataset";
import type { SpanishWord } from "@/app/exercises/syllables/spanish-words-dataset";
import type {
  SyllablesConfig,
  SyllablesQuestionResult,
} from "@/app/exercises/syllables/syllables.schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

interface SyllablesExerciseProps {
  config: SyllablesConfig;
}

interface QuestionState {
  currentWord: SpanishWord | null;
  scrambledSyllables: string[];
  selectedSyllables: string[];
}

export function Exercise({ config }: SyllablesExerciseProps) {
  const { syllablesCount } = config;
  const { currentQuestionIndex, addResult } = useExerciseExecution();

  const questionStartTime = useRef<number | null>(null);

  const [questionState, setQuestionState] = useState<QuestionState>({
    currentWord: null,
    scrambledSyllables: [],
    selectedSyllables: [],
  });

  // Get available words for the selected syllable count
  const availableWords = useMemo(
    () => getWordsBySyllableCount(syllablesCount),
    [syllablesCount]
  );

  // Handle syllable click
  function handleSyllableClick(syllable: string, index: number) {
    if (!questionState.currentWord) {
      return;
    }

    const updatedSelected = [...questionState.selectedSyllables, syllable];
    const updatedScrambled = questionState.scrambledSyllables.filter(
      (_, i) => i !== index
    );

    setQuestionState((prev) => ({
      ...prev,
      scrambledSyllables: updatedScrambled,
      selectedSyllables: updatedSelected,
    }));

    // Check if word is complete
    if (updatedSelected.length === questionState.currentWord.syllables.length) {
      const now = Date.now();
      const timeSpent = now - (questionStartTime.current ?? now);
      const result: SyllablesQuestionResult = {
        selectedSyllables: updatedSelected,
        targetSyllables: questionState.currentWord.syllables,
        targetWord: questionState.currentWord.word,
        timeExpired: false,
        timeSpent,
      };
      addResult(result);
    }
  }

  // Handle selected syllable click (to remove it)
  function handleSelectedSyllableClick(syllable: string, index: number) {
    const updatedSelected = questionState.selectedSyllables.filter(
      (_, i) => i !== index
    );
    const updatedScrambled = [...questionState.scrambledSyllables, syllable];

    setQuestionState((prev) => ({
      ...prev,
      scrambledSyllables: updatedScrambled,
      selectedSyllables: updatedSelected,
    }));
  }

  // Setup question when question changes
  // currentQuestionIndex intentionally triggers a reset.
  useEffect(() => {
    // Select a random word
    const randomIndex = Math.floor(Math.random() * availableWords.length);
    const word = availableWords[randomIndex];

    // Scramble syllables (Fisher-Yates shuffle)
    const scrambled = [...word.syllables];
    for (let i = scrambled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [scrambled[i], scrambled[j]] = [scrambled[j], scrambled[i]];
    }

    questionStartTime.current = Date.now();
    // oxlint-disable-next-line react/set-state-in-effect -- Generate a fresh shuffled trial after commit without randomizing during render.
    setQuestionState({
      currentWord: word,
      scrambledSyllables: scrambled,
      selectedSyllables: [],
    });
  }, [currentQuestionIndex, availableWords]);

  return (
    <div className="flex w-full max-w-6xl flex-col items-center gap-6 p-4">
      {/* Selected syllables */}
      <Card className="w-full max-w-2xl">
        <CardContent className="p-4">
          <div className="flex min-h-[3rem] flex-wrap items-center justify-center gap-2">
            {[...questionState.selectedSyllables.entries()].map(
              ([idx, syllable]) => (
                <Button
                  className="text-lg"
                  key={`selected-${syllable}-${idx}`}
                  onClick={() => handleSelectedSyllableClick(syllable, idx)}
                  size="sm"
                  variant="default"
                >
                  {syllable}
                </Button>
              )
            )}
          </div>
        </CardContent>
      </Card>

      {/* Available syllables */}
      <Card className="w-full max-w-2xl">
        <CardContent className="p-4">
          <div className="flex flex-wrap justify-center gap-2">
            {[...questionState.scrambledSyllables.entries()].map(
              ([idx, syllable]) => (
                <Button
                  className="text-2xl"
                  key={`scrambled-${syllable}-${idx}`}
                  onClick={() => handleSyllableClick(syllable, idx)}
                  size="lg"
                  variant="outline"
                >
                  {syllable}
                </Button>
              )
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
