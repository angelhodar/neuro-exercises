import { z } from "zod";
import { baseExerciseConfigSchema } from "@/lib/schemas/base-schemas";

export const categories = ["Frutas", "Animales", "Ropa"] as const;

export const configSchema = baseExerciseConfigSchema.extend({
  reverseOrder: z.boolean(),
});

export const defaultConfig: WordCategoryConfig = {
  automaticNextQuestion: true,
  endConditionType: "questions",
  reverseOrder: false,
  timeLimitSeconds: 0,
  totalQuestions: 4,
};

export const resultSchema = z.object({
  expectedCategory: z.enum(categories),
  isCorrect: z.boolean(),
  selectedCategory: z.enum(categories),
  word: z.string().min(1),
});

export type WordCategoryConfig = z.infer<typeof configSchema>;
export type WordCategoryResult = z.infer<typeof resultSchema>;
