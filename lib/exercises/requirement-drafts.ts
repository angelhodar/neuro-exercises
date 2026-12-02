import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { db } from "@/lib/db";
import { exerciseRequirementDrafts } from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";

interface SaveRequirementDraftInput {
  id: string;
  creatorId: string;
  revision: number;
  messages: ExerciseRefinementMessage[];
}

export async function createRequirementDraftFromIdea(
  creatorId: string,
  prompt: string
) {
  const [draft] = await db
    .insert(exerciseRequirementDrafts)
    .values({
      creatorId,
      id: randomUUID(),
      messages: [
        {
          id: randomUUID(),
          parts: [{ text: prompt, type: "text" }],
          role: "user",
        },
      ],
      title: prompt.slice(0, 160),
    })
    .returning({ id: exerciseRequirementDrafts.id });
  if (!draft) {
    throw new Error("No se pudo guardar el borrador. Inténtalo de nuevo.");
  }
  return draft;
}

export function findRequirementDraft(id: string, creatorId: string) {
  return db.query.exerciseRequirementDrafts.findFirst({
    where: and(
      eq(exerciseRequirementDrafts.id, id),
      eq(exerciseRequirementDrafts.creatorId, creatorId)
    ),
  });
}

export function listRequirementDrafts(creatorId: string) {
  return db
    .select({
      id: exerciseRequirementDrafts.id,
      title: exerciseRequirementDrafts.title,
      updatedAt: exerciseRequirementDrafts.updatedAt,
    })
    .from(exerciseRequirementDrafts)
    .where(
      and(
        eq(exerciseRequirementDrafts.creatorId, creatorId),
        isNull(exerciseRequirementDrafts.createdExerciseId)
      )
    )
    .orderBy(desc(exerciseRequirementDrafts.updatedAt))
    .limit(20);
}

export async function saveRequirementDraftTurn({
  id,
  creatorId,
  revision,
  messages,
}: SaveRequirementDraftInput) {
  const [draft] = await db
    .update(exerciseRequirementDrafts)
    .set({ messages, revision: sql`${exerciseRequirementDrafts.revision} + 1` })
    .where(
      and(
        eq(exerciseRequirementDrafts.id, id),
        eq(exerciseRequirementDrafts.creatorId, creatorId),
        eq(exerciseRequirementDrafts.revision, revision),
        isNull(exerciseRequirementDrafts.createdExerciseId)
      )
    )
    .returning({ revision: exerciseRequirementDrafts.revision });
  return draft;
}

export async function saveRequirementDraftResponse({
  id,
  creatorId,
  revision,
  messages,
}: SaveRequirementDraftInput) {
  const [saved] = await db
    .update(exerciseRequirementDrafts)
    .set({ messages })
    .where(
      and(
        eq(exerciseRequirementDrafts.id, id),
        eq(exerciseRequirementDrafts.creatorId, creatorId),
        eq(exerciseRequirementDrafts.revision, revision),
        isNull(exerciseRequirementDrafts.createdExerciseId)
      )
    )
    .returning({ id: exerciseRequirementDrafts.id });
  if (!saved) {
    throw exerciseErrors.DRAFT_CONFLICT();
  }
}

export async function linkRequirementDraftToExercise(
  id: string,
  creatorId: string,
  exerciseId: number
) {
  await db
    .update(exerciseRequirementDrafts)
    .set({ createdExerciseId: exerciseId })
    .where(
      and(
        eq(exerciseRequirementDrafts.id, id),
        eq(exerciseRequirementDrafts.creatorId, creatorId)
      )
    );
}
