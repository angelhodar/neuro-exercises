"use client";

import { Circle, Square, Star, Triangle } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type {
  Shape,
  Stimulus,
} from "@/app/exercises/stimulus-count/stimulus-count.schema";

interface StimulusGridProps {
  allowOverlap: boolean;
  stimuli: Stimulus[];
}

const STIMULUS_SIZE = 64;

function renderShape(shape: Shape, className: string) {
  switch (shape) {
    case "star": {
      return (
        <Star
          className={className}
          fill="currentColor"
          size={STIMULUS_SIZE}
          stroke="currentColor"
        />
      );
    }
    case "circle": {
      return (
        <Circle
          className={className}
          fill="currentColor"
          size={STIMULUS_SIZE}
          stroke="currentColor"
        />
      );
    }
    case "square": {
      return (
        <Square
          className={className}
          fill="currentColor"
          size={STIMULUS_SIZE}
          stroke="currentColor"
        />
      );
    }
    case "triangle": {
      return (
        <Triangle
          className={className}
          fill="currentColor"
          size={STIMULUS_SIZE}
          stroke="currentColor"
        />
      );
    }
    default: {
      return null;
    }
  }
}

export function StimulusGrid({ stimuli, allowOverlap }: StimulusGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<{ x: number; y: number }[]>([]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const placed: { x: number; y: number }[] = [];
    const maxX = Math.max(0, container.clientWidth - STIMULUS_SIZE);
    const maxY = Math.max(0, container.clientHeight - STIMULUS_SIZE);

    function isOverlapping(x: number, y: number): boolean {
      const padding = 8;
      return placed.some(
        (p) => Math.hypot(p.x - x, p.y - y) < STIMULUS_SIZE - padding
      );
    }

    for (const _stimulus of stimuli) {
      let x = 0;
      let y = 0;
      let attempts = 0;
      do {
        x = Math.random() * maxX;
        y = Math.random() * maxY;
        attempts += 1;
        if (allowOverlap) {
          break;
        }
      } while (attempts < 50 && isOverlapping(x, y));

      placed.push({ x, y });
    }

    setPositions(placed);
  }, [stimuli, allowOverlap]);

  return (
    <div
      className="relative h-[28rem] flex-1 rounded-md border bg-white dark:bg-gray-900"
      ref={containerRef}
    >
      {stimuli.map((stimulus, index) => {
        const position = positions[index];
        if (!position) {
          return null;
        }
        return (
          <div
            className="absolute flex items-center justify-center"
            data-testid="stimulus"
            key={`${stimulus.shape}-${stimulus.color}-${index}`}
            style={{
              height: STIMULUS_SIZE,
              left: position.x,
              top: position.y,
              width: STIMULUS_SIZE,
            }}
          >
            {renderShape(stimulus.shape, stimulus.color)}
          </div>
        );
      })}
    </div>
  );
}
