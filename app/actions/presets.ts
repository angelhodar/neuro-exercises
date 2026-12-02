"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/app/actions/users";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { exerciseConfigPresets } from "@/lib/db/schema";
import { reuseErrors } from "@/lib/errors/catalog";
import { withEvlogServerAction } from "@/lib/logs/server-action";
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

export const createExercisePreset = withEvlogServerAction(
  "preset.create",
  reuseErrors.SAVE_FAILED,
  async (data: { exerciseId: number; name: string; config: unknown }) => {
    const user = await requireAuth();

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

export const deleteExercisePreset = withEvlogServerAction(
  "preset.delete",
  reuseErrors.SAVE_FAILED,
  async (presetId: number) => {
    const user = await requireAuth();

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
