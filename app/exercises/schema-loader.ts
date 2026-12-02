import "server-only";

import type { ClientAssets } from "@/app/exercises/assets";

export async function loadExerciseSchema(slug: string) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The exercise module convention defines these schema exports.
  return (await import(`@/app/exercises/${slug}/${slug}.schema`)) as Pick<
    ClientAssets,
    "configSchema" | "resultSchema" | "defaultConfig"
  >;
}

export async function exerciseHasAssets(slug: string): Promise<boolean> {
  try {
    await loadExerciseSchema(slug);
    return true;
  } catch {
    return false;
  }
}
