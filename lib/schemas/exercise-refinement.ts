import { z } from "zod";

const conciseText = z.string().trim().min(1).max(2000);

export const exerciseBriefSchema = z.object({
  accessibilityConsiderations: z
    .array(conciseText)
    .max(8)
    .describe("Motor, visual, auditory, language, or usability considerations"),
  completionCriteria: conciseText.describe(
    "How a session or round ends, including timing or number of trials"
  ),
  configurableParameters: z
    .array(conciseText)
    .max(10)
    .describe("Controls the professional should be able to configure"),
  difficultyAndProgression: conciseText.describe(
    "How difficulty is defined and whether it changes during the exercise"
  ),
  feedback: conciseText.describe(
    "Feedback shown during and after the exercise"
  ),
  resultsToRecord: z
    .array(conciseText)
    .min(1)
    .max(10)
    .describe("Measures that should appear in the final results"),
  stimuli: z
    .array(conciseText)
    .min(1)
    .max(8)
    .describe("Content or media presented to the patient"),
  summary: conciseText.describe(
    "A concise, implementation-focused overview of the agreed exercise"
  ),
  taskFlow: z
    .array(conciseText)
    .min(2)
    .max(10)
    .describe("Ordered description of what happens during the exercise"),
});

export const MAX_BRIEF_FEEDBACK_LENGTH = 2000;

export const briefFeedbackSchema = z
  .string()
  .trim()
  .max(
    MAX_BRIEF_FEEDBACK_LENGTH,
    "Los cambios no pueden superar los 2000 caracteres"
  );

export const exerciseRevisionSchema = z.object({
  feedback: briefFeedbackSchema.min(1, "Explica qué quieres ajustar"),
});

export type ExerciseBrief = z.infer<typeof exerciseBriefSchema>;

export const draftVersionSchema = z.strictObject({
  draftId: z.uuid(),
  revision: z.number().int().nonnegative(),
});
export type DraftVersion = z.infer<typeof draftVersionSchema>;
export const renameDraftSchema = draftVersionSchema.extend({
  title: z.string().trim().min(1).max(100),
});
export type RenameDraft = z.infer<typeof renameDraftSchema>;

export const askUserQuestionOutputSchema = z.object({
  freeText: z.string().trim().max(1000).optional(),
  selected: z.array(z.string().trim().min(1).max(80)).max(4),
});
export const questionAnswerSchema = askUserQuestionOutputSchema
  .required()
  .strict()
  .refine(
    ({ selected, freeText }) => selected.length > 0 || freeText.length > 0,
    {
      message: "Selecciona una opción o escribe una respuesta",
      path: ["selected"],
    }
  );

export const refinementRequestSchema = draftVersionSchema.extend({
  action: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("continue") }),
    z.strictObject({
      type: z.literal("answer"),
      toolCallId: z.string().min(1),
      answer: questionAnswerSchema,
    }),
    exerciseRevisionSchema.extend({ type: z.literal("revise") }).strict(),
  ]),
});
export type RefinementAction = z.infer<
  typeof refinementRequestSchema
>["action"];
export type RefinementRequest = z.infer<typeof refinementRequestSchema>;
