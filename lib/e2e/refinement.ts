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

// Only fixture accounts in isolated previews use this deterministic sequence.
// Simulate an interrupted start and an interrupted first revision so the
// browser must resume both the original idea and a rejected proposal.
export function fixtureResponse(
  messages: ExerciseRefinementMessage[],
  revision: number
) {
  const id = crypto.randomUUID();
  if (revision === 1 || revision === 6) {
    return assistant([{ type: "text", text: "Sin propuesta" }], id);
  }
  if (messages.length === 1) {
    return assistant(
      [{ type: "reasoning", text: "Falta concretar la duración." }, question],
      id
    );
  }
  const revised = messages.some((message) =>
    message.parts.some(
      (part) =>
        part.type === "tool-proposeExerciseBrief" &&
        part.state === "output-available"
    )
  );
  return assistant(
    [
      revised
        ? {
            ...proposal,
            toolCallId: id,
            input: {
              brief: { ...brief, completionCriteria: "Cinco intentos" },
            },
          }
        : proposal,
    ],
    id
  );
}
