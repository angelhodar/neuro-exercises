"use server";

import { getGenerationPreviewSandbox } from "@/lib/ai/agents/common/exercise-workspace";
import { canEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { authErrors, exerciseErrors } from "@/lib/errors/catalog";
import { getExerciseById } from "@/lib/exercises/catalog";
import {
  getGenerationById,
  getLastCompletedGeneration,
  saveGenerationPreview,
} from "@/lib/exercises/generations";
import { useLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { withEvlogServerAction } from "@/lib/logs/server-action";

export const initializeExercisePreview = withEvlogServerAction(
  "exercise.preview",
  exerciseErrors.PREVIEW_FAILED,
  async (exerciseId: number, generationId?: number | null) => {
    const [user, exercise, selectedGeneration] = await Promise.all([
      requireAuth(),
      getExerciseById(exerciseId),
      typeof generationId === "number"
        ? getGenerationById(generationId)
        : getLastCompletedGeneration(exerciseId),
    ]);

    if (!exercise) {
      return recordFailure(exerciseErrors.NOT_FOUND());
    }
    if (!canEditExercise(exercise, user)) {
      return recordFailure(authErrors.FORBIDDEN());
    }

    if (
      !selectedGeneration?.codeBlobKey ||
      selectedGeneration.status !== "COMPLETED" ||
      selectedGeneration.exerciseId !== exercise.id
    ) {
      return recordFailure(exerciseErrors.CHECKPOINT_NOT_FOUND());
    }
    useLogger().set({ exerciseId, generationId: selectedGeneration.id });

    const sandbox = await getGenerationPreviewSandbox({
      checkpointBlobKey: selectedGeneration.codeBlobKey,
      exercise,
      generationId: selectedGeneration.id,
      sandboxName: selectedGeneration.sandboxId,
    });
    if (sandbox.name !== selectedGeneration.sandboxId) {
      await saveGenerationPreview(selectedGeneration.id, sandbox.name);
    }

    return {
      ok: true as const,
      sandboxName: sandbox.name,
      sandboxUrl: sandbox.domain(3000),
    };
  }
);
