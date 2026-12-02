"use client";

import type { PropsWithChildren } from "react";
import {
  CountdownDisplay,
  useCountdown,
} from "@/components/exercises/exercise-countdown";
import FloatingBottomBar from "@/components/exercises/exercise-floating-bar";
import { ExercisePresentation } from "@/components/exercises/exercise-presentation";
import { Card } from "@/components/ui/card";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

export function ExerciseContainer({ children }: PropsWithChildren) {
  const { exerciseState } = useExerciseExecution();
  const { countdown } = useCountdown();

  return (
    <Card className="relative flex h-full min-h-0 flex-1 items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 py-0">
      {exerciseState === "ready" && !countdown ? (
        <ExercisePresentation />
      ) : (
        <CountdownDisplay>{children}</CountdownDisplay>
      )}
      <FloatingBottomBar />
    </Card>
  );
}
