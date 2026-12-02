import "server-only";

import { asc, eq } from "drizzle-orm";
import { assertCanEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import type { ExerciseChatGeneration } from "@/lib/db/schema";
import { exerciseChatGeneration } from "@/lib/db/schema";
import { getExerciseById } from "@/lib/exercises/catalog";

export interface ExerciseGenerationUpdates {
  status?: ExerciseChatGeneration["status"];
  summary?: string;
  codeBlobKey?: string;
  sandboxId?: string | null;
}

async function authorizeExercise(exerciseId: number) {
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
  } catch (error) {
    console.error("Error getting exercise generations:", error);
    return [];
  }
}

export async function createExerciseGeneration(data: {
  exerciseId: number;
  prompt: string;
  status?: ExerciseChatGeneration["status"];
}): Promise<ExerciseChatGeneration | null> {
  try {
    const user = await authorizeExercise(data.exerciseId);

    const [generation] = await db
      .insert(exerciseChatGeneration)
      .values({
        exerciseId: data.exerciseId,
        prompt: data.prompt,
        status: data.status || "PENDING",
        userId: user.id,
      })
      .returning();

    return generation;
  } catch (error) {
    console.error("Error creating exercise generation:", error);
    return null;
  }
}

export async function updateExerciseGeneration(
  id: number,
  updates: ExerciseGenerationUpdates
): Promise<ExerciseChatGeneration | null> {
  try {
    const existing = await db.query.exerciseChatGeneration.findFirst({
      where: eq(exerciseChatGeneration.id, id),
    });
    if (!existing) {
      return null;
    }
    await authorizeExercise(existing.exerciseId);

    const [generation] = await db
      .update(exerciseChatGeneration)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(exerciseChatGeneration.id, id))
      .returning();

    return generation;
  } catch (error) {
    console.error("Error updating exercise generation:", error);
    return null;
  }
}

export async function getLastCompletedGeneration(
  exerciseId: number
): Promise<ExerciseChatGeneration | null> {
  try {
    await authorizeExercise(exerciseId);
    const generation = await db.query.exerciseChatGeneration.findFirst({
      orderBy: (generationTable, { desc }) => desc(generationTable.createdAt),
      where: (generationTable, { eq: equals, and }) =>
        and(
          equals(generationTable.status, "COMPLETED"),
          equals(generationTable.exerciseId, exerciseId)
        ),
    });

    return generation || null;
  } catch (error) {
    console.error("Error getting last completed generation:", error);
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
  } catch (error) {
    console.error("Error getting generation by id:", error);
    return null;
  }
}
