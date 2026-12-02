"use server";

import { getGenerationPreviewSandbox } from "@/lib/ai/agents/common/exercise-workspace";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import { recordFailure, runServerAction } from "@/lib/evlog";
import { getExerciseById } from "@/lib/exercises/catalog";
import {
  getGenerationById,
  getLastCompletedGeneration,
  updateExerciseGeneration,
} from "@/lib/exercises/generations";

export async function initializeExercisePreview(
  exerciseId: number,
  generationId?: number | null
) {
  return await runServerAction(
    "exercise.preview",
    exerciseErrors.PREVIEW_FAILED,
    async (log) => {
      const [user, exercise, latestGeneration] = await Promise.all([
        requireAuth(undefined, log),
        getExerciseById(exerciseId),
        getLastCompletedGeneration(exerciseId),
      ]);

      if (!exercise) {
        return recordFailure(log, exerciseErrors.NOT_FOUND());
      }
      if (!canEditExercise(exercise, user)) {
        return recordFailure(log, authErrors.FORBIDDEN());
      }

      const selectedGeneration =
        generationId !== null && generationId !== undefined
          ? await getGenerationById(generationId)
          : latestGeneration;
      if (
        !selectedGeneration?.codeBlobKey ||
        selectedGeneration.exerciseId !== exercise.id
      ) {
        return recordFailure(log, exerciseErrors.CHECKPOINT_NOT_FOUND());
      }
      log.set({ exerciseId, generationId: selectedGeneration.id });

      const sandbox = await getGenerationPreviewSandbox({
        checkpointBlobKey: selectedGeneration.codeBlobKey,
        exercise,
        generationId: selectedGeneration.id,
        sandboxName: selectedGeneration.sandboxId,
      });
      if (sandbox.name !== selectedGeneration.sandboxId) {
        await updateExerciseGeneration(selectedGeneration.id, {
          sandboxId: sandbox.name,
        });
      }

      return {
        ok: true as const,
        sandboxName: sandbox.name,
        sandboxUrl: sandbox.domain(3000),
      };
    }
  );
}
