import { notFound } from "next/navigation";
import { getExerciseFromSandboxEnv } from "@/app/exercises/[slug]/parsers";
import { loadClientAssets } from "@/app/exercises/client-loader";
import { ExerciseConfigForm } from "@/components/exercises/exercise-config-form";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function ExerciseConfigPage({ params }: PageProps) {
  const { slug } = await params;

  const exercise = getExerciseFromSandboxEnv();
  const assets = await loadClientAssets(slug);

  if (!(assets && exercise)) {
    notFound();
  }

  const { ConfigFieldsComponent } = assets;

  return (
    <div className="container mx-auto flex min-h-full flex-1 items-center justify-center py-8">
      <ExerciseConfigForm
        exerciseId={exercise.id}
        slug={slug}
        title={exercise.displayName}
      >
        <ConfigFieldsComponent />
      </ExerciseConfigForm>
    </div>
  );
}
