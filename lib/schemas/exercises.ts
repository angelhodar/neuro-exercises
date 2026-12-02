import { z } from "zod";
import { exerciseBriefSchema } from "@/lib/schemas/exercise-refinement";

export const exerciseIdeaSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, "El prompt es obligatorio")
    .max(5000, "La descripción es demasiado larga"),
});

export const createExerciseSchema = z.object({
  brief: exerciseBriefSchema,
  draftId: z.uuid().optional(),
  draftRevision: z.number().int().min(0).optional(),
});

// Schema para editar ejercicios existentes
export const updateExerciseSchema = z.object({
  audioPrompt: z.string().optional(),
  description: z.string().min(1, "La descripción es obligatoria"),
  displayName: z.string().min(1, "El nombre es obligatorio"),
  file: z.instanceof(File).optional(),
  id: z.number(),
  tags: z.array(z.string()).min(1, "Debe tener al menos un tag"),
  thumbnailPrompt: z.string().optional(),
});

// Schema para la respuesta generada por AI
export const generatedExerciseSchema = z.object({
  audioPrompt: z
    .string()
    .describe(
      "Descripción concisa en español para generar las instrucciones de audio del ejercicio. Debe explicar claramente qué debe hacer el usuario, cómo funciona el ejercicio y cualquier instrucción importante. Entre 50-100 palabras, en tono amigable."
    ),
  description: z
    .string()
    .describe(
      "Descripción profesional y detallada del ejercicio que explique claramente qué hace el usuario, qué habilidades cognitivas entrena y cómo funciona. Entre 50-150 palabras."
    ),
  displayName: z
    .string()
    .describe(
      "Nombre atractivo y profesional del ejercicio que será visible para los usuarios. Debe ser claro, conciso y motivador (ej: 'Test de Stroop', 'Torre de Hanoi', 'Secuencia de colores')."
    ),
  slug: z
    .string()
    .describe(
      "Identificador único en formato kebab-case, descriptivo y muy breve, máximo 3-4 palabras (ej: 'visual-memory-sequence', 'attention-numbers'). Solo letras minúsculas, números y guiones."
    ),
  tags: z
    .array(z.string())
    .describe(
      "Lista de 3-5 etiquetas relevantes en español que categoricen el ejercicio. Usar términos como: 'memoria', 'atención', 'cognitivo', 'visual', 'espacial', 'secuencia', 'números', 'colores', 'tiempo de reacción', 'foco', 'memoria de trabajo', etc."
    ),
  thumbnailPrompt: z
    .string()
    .describe(
      "Descripción visual concisa en inglés para generar la imagen thumbnail del ejercicio. Debe describir elementos visuales específicos que representen el ejercicio (ej: 'Colorful memory cards arranged in sequence', 'Numbers floating in space for attention exercise'). Máximo 20 palabras."
    ),
});

// Schema para registrar ejercicios con código existente (sin generación AI)
export const registerExerciseSchema = z.object({
  description: z.string().optional(),
  displayName: z.string().min(1, "El nombre es obligatorio"),
  file: z.instanceof(File).optional(),
  slug: z.string().min(1, "El slug es obligatorio"),
  tags: z.array(z.string()),
  thumbnailPrompt: z.string().optional(),
});

export type CreateExerciseSchema = z.infer<typeof createExerciseSchema>;
export type ExerciseIdeaSchema = z.infer<typeof exerciseIdeaSchema>;
export type UpdateExerciseSchema = z.infer<typeof updateExerciseSchema>;
export type GeneratedExerciseSchema = z.infer<typeof generatedExerciseSchema>;
export type RegisterExerciseSchema = z.infer<typeof registerExerciseSchema>;
