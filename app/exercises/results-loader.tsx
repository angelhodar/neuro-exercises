import "server-only";

import type { ComponentType } from "react";
import { loadExerciseSchema } from "@/app/exercises/schema-loader";

export async function loadExerciseResults(slug: string) {
  try {
    const [{ Results }, { configSchema, resultSchema }] = await Promise.all([
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Result props correspond to the schemas in the same slug directory.
      import(`@/app/exercises/${slug}/${slug}.results`) as Promise<{
        Results: ComponentType<Record<string, unknown>>;
      }>,
      loadExerciseSchema(slug),
    ]);

    return {
      configSchema,
      resultSchema,
      ResultsComponent: Results,
    };
  } catch (error) {
    console.error(`Failed to load exercise results for slug: ${slug}`, error);
    return null;
  }
}
