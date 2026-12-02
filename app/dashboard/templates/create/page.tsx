import { exerciseHasAssets } from "@/app/exercises/schema-loader";
import { getExercises } from "@/lib/exercises/catalog";
import CreateTemplateForm from "./create-template-form";

export const dynamic = "force-dynamic";

export default async function CreateTemplatePage() {
  const exercises = await getExercises();

  const exerciseAssetChecks = await Promise.all(
    exercises.map(async (exercise) => ({
      ...exercise,
      hasAssets: await exerciseHasAssets(exercise.slug),
    }))
  );

  const filteredExercises = exerciseAssetChecks.filter(
    (exercise) => exercise.hasAssets
  );

  return <CreateTemplateForm exercises={filteredExercises} />;
}
