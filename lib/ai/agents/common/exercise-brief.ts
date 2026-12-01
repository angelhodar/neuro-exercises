import type { ExerciseBrief } from "@/lib/schemas/exercise-refinement";

export const APPROVED_BRIEF_HEADING = "# Especificación acordada del ejercicio";

function list(items: string[]) {
  return items.length > 0
    ? items.map((item) => `- ${item}`).join("\n")
    : "- Ninguna consideración adicional";
}

export function formatExerciseBrief(brief: ExerciseBrief) {
  return `${APPROVED_BRIEF_HEADING}

Resumen acordado: ${brief.summary}

## Configuración
### Parámetros configurables
${list(brief.configurableParameters)}

### Dificultad y progresión
${brief.difficultyAndProgression}

## Actividad
### Estímulos
${list(brief.stimuli)}

### Flujo de la tarea
${brief.taskFlow.map((step, index) => `${index + 1}. ${step}`).join("\n")}

### Criterio de finalización
${brief.completionCriteria}

### Feedback
${brief.feedback}

## Resultados
${list(brief.resultsToRecord)}

## Accesibilidad
${list(brief.accessibilityConsiderations)}`;
}
