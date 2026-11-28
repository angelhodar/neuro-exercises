"use client";

// oxlint-disable-next-line import/no-namespace -- Motion exposes animated elements through this namespace.
import * as m from "motion/react-m";
import { cn } from "@/lib/utils";

interface CellProps {
  disabled: boolean;
  isSelected: boolean;
  isTarget: boolean;
  onClick: () => void;
}

export function Cell({ isTarget, isSelected, onClick, disabled }: CellProps) {
  return (
    <m.button
      animate={isTarget && !isSelected ? { scale: [1, 1.05, 1] } : {}}
      aria-label={isTarget ? "Celda objetivo" : "Celda de la cuadrícula"}
      className={cn(
        "aspect-square h-full w-full rounded-md transition-colors",
        isTarget && "bg-green-500 hover:bg-green-600",
        !isTarget && isSelected && "bg-blue-500",
        !(isTarget || isSelected) &&
          "bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600"
      )}
      disabled={disabled}
      onClick={onClick}
      transition={{ duration: 0.3 }}
      whileTap={{ scale: 0.95 }}
    />
  );
}
