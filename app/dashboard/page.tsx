import Link from "next/link";
import {
  DashboardHeader,
  DashboardHeaderActions,
  DashboardHeaderDescription,
  DashboardHeaderTitle,
} from "@/app/dashboard/dashboard-header";
import EditExerciseButton from "@/app/dashboard/exercises/edit-exercise";
import RegisterExerciseButton from "@/app/dashboard/exercises/register-exercise-button";
import { getUnregisteredExerciseSlugs } from "@/app/exercises/scanner";
import { exerciseHasAssets } from "@/app/exercises/schema-loader";
import { CardActionStop } from "@/components/exercises/card-action-stop";
import {
  ExerciseCard,
  ExerciseCardThumbnail,
  ExerciseCardTitle,
} from "@/components/exercises/exercise-card";
import { Button } from "@/components/ui/button";
import { getExercises } from "@/lib/exercises/catalog";
import ExerciseSearch from "./exercise-search";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;

  const [exercises, unregisteredSlugs] = await Promise.all([
    getExercises(undefined, q),
    getUnregisteredExerciseSlugs(),
  ]);

  const exerciseAssetChecks = await Promise.all(
    exercises.map(async (exercise) => ({
      ...exercise,
      hasAssets: await exerciseHasAssets(exercise.slug),
    }))
  );

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <DashboardHeader>
        <div>
          <DashboardHeaderTitle>Ejercicios</DashboardHeaderTitle>
          <DashboardHeaderDescription>
            Gestiona y configura los ejercicios cognitivos.
          </DashboardHeaderDescription>
        </div>
        <DashboardHeaderActions>
          <ExerciseSearch />
          <RegisterExerciseButton unregisteredSlugs={unregisteredSlugs} />
          <Button render={<Link href="/dashboard/exercises/create" />}>
            Crear nuevo ejercicio
          </Button>
        </DashboardHeaderActions>
      </DashboardHeader>
      {exerciseAssetChecks.length > 0 ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {exerciseAssetChecks.map((exercise) => (
            <Link
              className="group block h-full focus:outline-none"
              href={
                exercise.hasAssets
                  ? `/exercises/${exercise.slug}`
                  : `/dashboard/exercises/${exercise.slug}`
              }
              key={exercise.id}
            >
              <ExerciseCard
                className="h-full transition-all group-focus:ring-2 group-focus:ring-primary/40 hover:-translate-y-0.5 hover:shadow-lg"
                exercise={exercise}
              >
                <div className="relative">
                  <ExerciseCardThumbnail />
                  <CardActionStop className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100">
                    <EditExerciseButton exercise={exercise} />
                  </CardActionStop>
                </div>
                <ExerciseCardTitle />
              </ExerciseCard>
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-center text-muted-foreground">
          No se encontraron ejercicios.
        </p>
      )}
    </div>
  );
}
