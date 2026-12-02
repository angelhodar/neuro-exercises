import { notFound } from "next/navigation";
import { getExercisePresets } from "@/app/actions/presets";
import { getCurrentUser } from "@/app/actions/users";
import { exerciseHasAssets } from "@/app/exercises/schema-loader";
import { ExerciseConfigForm } from "@/components/exercises/exercise-config-form";
import { getExerciseBySlug } from "@/lib/exercises/catalog";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function ExerciseConfigPage({ params }: PageProps) {
  const { slug } = await params;

  const [exercise, hasAssets, user] = await Promise.all([
    getExerciseBySlug(slug),
    exerciseHasAssets(slug),
    getCurrentUser(),
  ]);

  if (!(exercise && hasAssets)) {
    notFound();
  }

  const presets = user ? await getExercisePresets(exercise.id) : [];

  return (
    <div className="container mx-auto flex min-h-full flex-1 items-center justify-center py-8">
      <ExerciseConfigForm
        exerciseId={exercise.id}
        presets={user ? presets : undefined}
        slug={slug}
        title={exercise.displayName}
      />
    </div>
  );
}
