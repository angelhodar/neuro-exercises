import "server-only";

import { and, asc, eq, isNotNull } from "drizzle-orm";
import { assertCanEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import type { ExerciseChatGeneration } from "@/lib/db/schema";
import { exerciseChatGeneration } from "@/lib/db/schema";
import { getExerciseById } from "@/lib/exercises/catalog";
import { canReusePreviewSandbox } from "@/lib/sandbox/identity";

export async function authorizeExercise(exerciseId: number) {
  const [user, exercise] = await Promise.all([
    requireAuth(),
    getExerciseById(exerciseId),
  ]);

  if (!exercise) {
    throw new Error("Ejercicio no encontrado");
  }
  assertCanEditExercise(exercise, user);
  return user;
}

export async function getExerciseGenerations(
  exerciseId: number
): Promise<ExerciseChatGeneration[]> {
  try {
    await authorizeExercise(exerciseId);
    const generations = await db.query.exerciseChatGeneration.findMany({
      orderBy: asc(exerciseChatGeneration.createdAt),
      where: eq(exerciseChatGeneration.exerciseId, exerciseId),
    });

    return generations;
  } catch {
    return [];
  }
}

export async function createInitialGeneration(
  exerciseId: number,
  prompt: string
): Promise<ExerciseChatGeneration | null> {
  try {
    const user = await authorizeExercise(exerciseId);

    const [generation] = await db
      .insert(exerciseChatGeneration)
      .values({ exerciseId, prompt, status: "PENDING", userId: user.id })
      .returning();

    return generation;
  } catch {
    return null;
  }
}

export async function saveGenerationPreview(
  id: number,
  sandboxId: string
): Promise<ExerciseChatGeneration | null> {
  try {
    const existing = await getGenerationById(id);
    if (!existing || !canReusePreviewSandbox(sandboxId, id)) {
      return null;
    }
    const [generation] = await db
      .update(exerciseChatGeneration)
      .set({ sandboxId })
      .where(
        and(
          eq(exerciseChatGeneration.id, id),
          eq(exerciseChatGeneration.exerciseId, existing.exerciseId),
          eq(exerciseChatGeneration.status, "COMPLETED"),
          isNotNull(exerciseChatGeneration.codeBlobKey)
        )
      )
      .returning();

    return generation ?? null;
  } catch {
    return null;
  }
}

export async function getLastCompletedGeneration(
  exerciseId: number
): Promise<ExerciseChatGeneration | null> {
  try {
    await authorizeExercise(exerciseId);
    const generation = await db.query.exerciseChatGeneration.findFirst({
      orderBy: (table, { desc }) => [desc(table.createdAt), desc(table.id)],
      where: and(
        eq(exerciseChatGeneration.status, "COMPLETED"),
        eq(exerciseChatGeneration.exerciseId, exerciseId),
        isNotNull(exerciseChatGeneration.codeBlobKey)
      ),
    });

    return generation || null;
  } catch {
    return null;
  }
}

export async function getGenerationById(
  id: number
): Promise<ExerciseChatGeneration | null> {
  try {
    const generation = await db.query.exerciseChatGeneration.findFirst({
      where: eq(exerciseChatGeneration.id, id),
    });

    if (!generation) {
      return null;
    }
    await authorizeExercise(generation.exerciseId);

    return generation;
  } catch {
    return null;
  }
}
