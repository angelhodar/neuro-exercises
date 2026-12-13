import { validateUIMessages } from "ai";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { DraftEditor } from "@/app/dashboard/exercises/create/draft-editor";
import { ExerciseCreationProvider } from "@/app/dashboard/exercises/create/exercise-creation-provider";
import { exerciseRefinementTools } from "@/lib/ai/agents/refiner/agent";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { requireAuth } from "@/lib/auth/require-auth";
import { getExerciseById } from "@/lib/exercises/catalog";
import { findRequirementDraft } from "@/lib/exercises/requirement-drafts";

export default async function DraftPage({
  params,
}: {
  params: Promise<{ draftId: string }>;
}) {
  const user = await requireAuth();
  const { draftId } = await params;
  if (!z.uuid().safeParse(draftId).success) {
    notFound();
  }
  const draft = await findRequirementDraft(draftId, user.id);
  if (!draft) {
    notFound();
  }
  if (draft.createdExerciseId) {
    const exercise = await getExerciseById(draft.createdExerciseId);
    if (!exercise) {
      notFound();
    }
    redirect(`/dashboard/exercises/${exercise.slug}`);
  }
  if (draft.approving) {
    return (
      <main className="space-y-3 p-5">
        <h1 className="text-xl font-semibold">Preparando ejercicio...</h1>
        <p>
          La creación ya está en curso. Cuando termine, este enlace abrirá el
          ejercicio.
        </p>
        <Link
          href="/dashboard/exercises/create"
          prefetch={false}
          className="text-primary hover:underline"
        >
          Mis borradores
        </Link>
      </main>
    );
  }
  const messages = await validateUIMessages<ExerciseRefinementMessage>({
    messages: draft.messages,
    tools: exerciseRefinementTools,
  });
  return (
    <ExerciseCreationProvider
      key={`${draft.id}:${draft.revision}`}
      draft={{ id: draft.id, messages, revision: draft.revision }}
    >
      <DraftEditor />
    </ExerciseCreationProvider>
  );
}
