"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { PropsWithChildren } from "react";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";

interface CountdownContextType {
  countdown: number;
  startCountdown: () => void;
}

const CountdownContext = createContext<CountdownContextType | undefined>(
  undefined
);

export function useCountdown() {
  const context = useContext(CountdownContext);

  if (!context) {
    throw new Error("useCountdown debe usarse dentro de un CountdownProvider");
  }

  return context;
}

export function CountdownProvider({ children }: PropsWithChildren) {
  const { startExercise } = useExerciseExecution();
  const [countdown, setCountdown] = useState<number>(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(
    () => () => {
      clearInterval(intervalRef.current ?? undefined);
    },
    []
  );

  const startCountdown = () => {
    setCountdown(3);

    clearInterval(intervalRef.current ?? undefined);

    intervalRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev > 1) {
          return prev - 1;
        }
        clearInterval(intervalRef.current ?? undefined);
        return 0;
      });
    }, 1000);
  };

  useEffect(() => {
    if (countdown === 0 && intervalRef.current === null) {
      return;
    }

    if (countdown === 0) {
      startExercise();
      clearInterval(intervalRef.current ?? undefined);
      intervalRef.current = null;
    }
  }, [countdown, startExercise]);

  return (
    <CountdownContext.Provider value={{ countdown, startCountdown }}>
      {children}
    </CountdownContext.Provider>
  );
}

export function CountdownDisplay({ children }: PropsWithChildren) {
  const { countdown } = useCountdown();

  if (countdown > 0) {
    return (
      <div className="bg-opacity-90 absolute inset-0 z-10 flex items-center justify-center bg-white">
        <div className="animate-pulse text-8xl font-bold text-blue-600">
          {countdown}
        </div>
      </div>
    );
  }

  return children;
}
