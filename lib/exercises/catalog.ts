import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { exercises } from "@/lib/db/schema";
import type { Exercise } from "@/lib/db/schema";

export async function getExercises(slugs?: string[], query?: string) {
  if (slugs && slugs.length > 0) {
    return await db.query.exercises.findMany({
      where: (exerciseTable, { inArray }) => inArray(exerciseTable.slug, slugs),
    });
  }

  return await db.query.exercises.findMany({
    where: query
      ? (exerciseTable, { ilike }) =>
          ilike(exerciseTable.displayName, `%${query}%`)
      : undefined,
  });
}

export async function getExerciseById(id: number): Promise<Exercise | null> {
  try {
    const exercise = await db.query.exercises.findFirst({
      where: eq(exercises.id, id),
    });
    return exercise ?? null;
  } catch (error) {
    console.error("Error getting exercise by ID:", error);
    return null;
  }
}

export async function getExerciseBySlug(
  slug: string
): Promise<Exercise | null> {
  try {
    const exercise = await db.query.exercises.findFirst({
      where: eq(exercises.slug, slug),
    });
    return exercise ?? null;
  } catch (error) {
    console.error("Error getting exercise by slug:", error);
    return null;
  }
}

export async function getRegisteredExerciseSlugs(): Promise<string[]> {
  const rows = await db.query.exercises.findMany({ columns: { slug: true } });
  return rows.map(({ slug }) => slug);
}
