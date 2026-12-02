import "server-only";

import type { ComponentType } from "react";
import { loadExerciseSchema } from "@/app/exercises/schema-loader";

export async function loadExercise(slug: string) {
  try {
    const [{ Exercise }, { configSchema, defaultConfig }] = await Promise.all([
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Exercise props correspond to the config schema in the same slug directory.
      import(`@/app/exercises/${slug}/${slug}.exercise`) as Promise<{
        Exercise: ComponentType<{ config: Record<string, unknown> }>;
      }>,
      loadExerciseSchema(slug),
    ]);

    return {
      configSchema,
      defaultConfig,
      ExerciseComponent: Exercise,
    };
  } catch (error) {
    console.error(`Failed to load exercise for slug: ${slug}`, error);
    return null;
  }
}
