"use client";

import type { DiffWord } from "@/lib/utils";

interface DiffViewerProps {
  diffWords: DiffWord[];
}

function getWordStyle(type: DiffWord["type"]) {
  switch (type) {
    case "unchanged": {
      return "text-green-700 bg-green-100";
    }
    case "added": {
      return "text-red-700 bg-red-100";
    }
    case "removed": {
      return "text-red-700 bg-red-100 line-through";
    }
    default: {
      return "";
    }
  }
}

function getWordLabel(type: DiffWord["type"]) {
  switch (type) {
    case "unchanged": {
      return "Coincide";
    }
    case "added": {
      return "Añadido";
    }
    case "removed": {
      return "Eliminado";
    }
    default: {
      return "";
    }
  }
}

export function DiffViewer({ diffWords }: DiffViewerProps) {
  return (
    <div className="rounded-md border bg-gray-50 p-4">
      <div className="flex flex-wrap gap-1">
        {diffWords.map((word) => (
          <span
            className={`rounded px-1 py-0.5 text-sm font-medium ${getWordStyle(word.type)}`}
            key={`${word.text}-${word.type}`}
            title={getWordLabel(word.type)}
          >
            {word.text}
          </span>
        ))}
      </div>
    </div>
  );
}
