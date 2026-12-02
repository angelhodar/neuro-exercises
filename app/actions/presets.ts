"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/app/actions/users";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { exerciseConfigPresets } from "@/lib/db/schema";
import { reuseErrors } from "@/lib/errors/catalog";
import { runServerAction } from "@/lib/evlog";
import { baseExerciseConfigSchema } from "@/lib/schemas/base-schemas";

const presetConfigSchema = z.looseObject(baseExerciseConfigSchema.shape);

export async function getExercisePresets(exerciseId: number) {
  const user = await getCurrentUser();

  if (!user) {
    return [];
  }

  return await db.query.exerciseConfigPresets.findMany({
    orderBy: (preset) => preset.name,
    where: and(
      eq(exerciseConfigPresets.exerciseId, exerciseId),
      eq(exerciseConfigPresets.creatorId, user.id)
    ),
  });
}

export async function createExercisePreset(data: {
  exerciseId: number;
  name: string;
  config: unknown;
}) {
  return await runServerAction(
    "preset.create",
    reuseErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      const [preset] = await db
        .insert(exerciseConfigPresets)
        .values({
          config: presetConfigSchema.parse(data.config),
          creatorId: user.id,
          exerciseId: data.exerciseId,
          name: data.name,
        })
        .returning();

      revalidatePath("/dashboard");
      return { data: preset, ok: true as const };
    }
  );
}

export async function deleteExercisePreset(presetId: number) {
  return await runServerAction(
    "preset.delete",
    reuseErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);

      await db
        .delete(exerciseConfigPresets)
        .where(
          and(
            eq(exerciseConfigPresets.id, presetId),
            eq(exerciseConfigPresets.creatorId, user.id)
          )
        );

      revalidatePath("/dashboard");
      return { ok: true as const };
    }
  );
}
