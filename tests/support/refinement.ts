import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";

import type { ExerciseBrief } from "@/lib/schemas/exercise-refinement";

export const brief: ExerciseBrief = {
  accessibilityConsiderations: [],
  completionCriteria: "Diez intentos",
  configurableParameters: ["Número de intentos"],
  difficultyAndProgression: "Dificultad fija",
  feedback: "Indicar si la respuesta es correcta",
  resultsToRecord: ["Aciertos"],
  stimuli: ["Imágenes"],
  summary: "Ejercicio de atención",
  taskFlow: ["Mostrar una imagen", "Registrar la respuesta"],
};

export type Part = ExerciseRefinementMessage["parts"][number];
export const proposal = {
  input: { brief },
  state: "input-available",
  toolCallId: "brief-1",
  type: "tool-proposeExerciseBrief",
} satisfies Part;
export const question = {
  input: { question: "¿Cuántos intentos?" },
  state: "input-available",
  toolCallId: "question-1",
  type: "tool-askUserQuestion",
} satisfies Part;

export function assistant(
  parts: Part[],
  id = "assistant-1"
): ExerciseRefinementMessage {
  return { id, parts: [{ type: "step-start" }, ...parts], role: "assistant" };
}
