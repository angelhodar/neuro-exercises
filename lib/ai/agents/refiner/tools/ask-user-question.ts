import { tool } from "ai";
import { z } from "zod";

const askUserQuestionOptionSchema = z.object({
  description: z
    .string()
    .trim()
    .max(240)
    .optional()
    .describe("Optional one-line explanation shown under the label"),
  label: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe('Short answer label, for example "Palabras" or "Con tiempo"'),
});

const askUserQuestionInputSchema = z
  .object({
    multiSelect: z
      .boolean()
      .optional()
      .describe("Set true when several options can apply at once"),
    options: z
      .array(askUserQuestionOptionSchema)
      .min(2)
      .max(4)
      .optional()
      .describe(
        "Two to four useful choices when the answer set is enumerable. Omit for open questions."
      ),
    question: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe(
        "The single question to ask, in the professional's language. Never bundle multiple questions."
      ),
  })
  .superRefine((input, context) => {
    const labels = input.options?.map((option) => option.label);
    if (labels && new Set(labels).size !== labels.length) {
      context.addIssue({
        code: "custom",
        message: "Las opciones deben tener etiquetas diferentes",
        path: ["options"],
      });
    }
  });

const askUserQuestionOutputSchema = z.object({
  freeText: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .describe("Free-text detail supplied alongside or instead of a choice"),
  selected: z
    .array(z.string().trim().min(1).max(80))
    .max(4)
    .describe("Labels of the selected options"),
});

export type AskUserQuestionInput = z.infer<typeof askUserQuestionInputSchema>;
export type AskUserQuestionOutput = z.infer<typeof askUserQuestionOutputSchema>;

export const askUserQuestionTool = tool({
  description:
    "Ask the professional one important question as an interactive card. This is the only way to ask a question. The card supports choices, free text, and a combination of both.",
  inputSchema: askUserQuestionInputSchema,
  outputSchema: askUserQuestionOutputSchema,
});
