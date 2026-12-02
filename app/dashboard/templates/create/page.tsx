import { getExercises } from "@/app/actions/exercises";
import CreateTemplateForm from "@/app/dashboard/templates/create/create-template-form";
import { exerciseHasAssets } from "@/app/exercises/loader";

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
