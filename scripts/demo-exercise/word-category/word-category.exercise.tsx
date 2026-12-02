"use client";

import { Button } from "@/components/ui/button";
import { useExerciseExecution } from "@/hooks/use-exercise-execution";
import { categories } from "@/scripts/demo-exercise/word-category/word-category.schema";
import type {
  WordCategoryConfig,
  WordCategoryResult,
} from "@/scripts/demo-exercise/word-category/word-category.schema";

const words = [
  { category: "Frutas", text: "Manzana" },
  { category: "Animales", text: "Gato" },
  { category: "Frutas", text: "Pera" },
  { category: "Ropa", text: "Zapato" },
] as const;

export function Exercise({ config }: { config: WordCategoryConfig }) {
  const {
    addResult,
    currentQuestionIndex,
    exerciseState,
    waitingForNextQuestionTrigger,
  } = useExerciseExecution();
  const position = currentQuestionIndex % words.length;
  const index = config.reverseOrder ? words.length - 1 - position : position;
  const item = words[index];
  const canAnswer =
    exerciseState === "executing" && !waitingForNextQuestionTrigger;

  function chooseCategory(category: WordCategoryResult["selectedCategory"]) {
    const result: WordCategoryResult = {
      expectedCategory: item.category,
      isCorrect: category === item.category,
      selectedCategory: category,
      word: item.text,
    };
    addResult(result);
  }

  return (
    <section className="space-y-6 p-6 text-center">
      <p>Elige la categoría de esta palabra:</p>
      <h2 className="text-3xl font-semibold">{item.text}</h2>
      <div className="flex flex-wrap justify-center gap-3">
        {categories.map((category) => (
          <Button
            disabled={!canAnswer}
            key={category}
            onClick={() => chooseCategory(category)}
            type="button"
          >
            {category}
          </Button>
        ))}
      </div>
    </section>
  );
}
