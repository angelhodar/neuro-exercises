import "server-only";

import type { ExerciseAssets } from "@/app/exercises/assets";
import { loadClientAssets } from "@/app/exercises/client-loader";

export type { ClientAssets, ExerciseAssets } from "@/app/exercises/assets";

export async function loadExerciseAssets(
  slug: string
): Promise<ExerciseAssets | null> {
  try {
    const [{ Exercise }, { Results }, clientAssets] = await Promise.all([
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Exercise props correspond to the config schema in the same slug directory.
      import(`@/app/exercises/${slug}/${slug}.exercise`) as Promise<{
        Exercise: ExerciseAssets["ExerciseComponent"];
      }>,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Result props correspond to the schemas in the same slug directory.
      import(`@/app/exercises/${slug}/${slug}.results`) as Promise<{
        Results: ExerciseAssets["ResultsComponent"];
      }>,
      loadClientAssets(slug),
    ]);

    if (!clientAssets) {
      return null;
    }

    return {
      ...clientAssets,
      ExerciseComponent: Exercise,
      ResultsComponent: Results,
    };
  } catch (error) {
    console.error(`Failed to load exercise assets for slug: ${slug}`, error);
    return null;
  }
}

export async function exerciseHasAssets(slug: string): Promise<boolean> {
  try {
    await import(`@/app/exercises/${slug}/${slug}.schema`);
    return true;
  } catch {
    return false;
  }
}
