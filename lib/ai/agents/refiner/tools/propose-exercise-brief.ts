import { tool } from "ai";
import { z } from "zod";
import {
  briefFeedbackSchema,
  exerciseBriefSchema,
} from "@/lib/schemas/exercise-refinement";

const proposeExerciseBriefInputSchema = z.object({
  brief: exerciseBriefSchema,
});

export const proposeExerciseBriefOutputSchema = z
  .object({
    accepted: z.boolean(),
    feedback: briefFeedbackSchema.optional(),
  })
  .superRefine((answer, context) => {
    if (!(answer.accepted || answer.feedback)) {
      context.addIssue({
        code: "custom",
        message: "Explica qué quieres ajustar",
        path: ["feedback"],
      });
    }
  });

export const proposeExerciseBriefTool = tool({
  description:
    "Present the complete exercise specification for approval. A result with accepted false and feedback requests a revision of this exact proposal. Call this as soon as the requirements are clear.",
  inputSchema: proposeExerciseBriefInputSchema,
  outputSchema: proposeExerciseBriefOutputSchema,
});
