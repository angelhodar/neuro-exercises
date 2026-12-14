import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import { getDraftStep } from "@/lib/ai/agents/refiner/brief-approval";
import { db } from "@/lib/db";
import {
  exerciseChatGeneration,
  exerciseRequirementDrafts as drafts,
  exercises,
} from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import type { DraftVersion } from "@/lib/schemas/exercise-refinement";

interface OwnedDraft extends DraftVersion {
  creatorId: string;
}

function currentDraft({ draftId, creatorId, revision }: OwnedDraft) {
  return and(
    eq(drafts.id, draftId),
    eq(drafts.creatorId, creatorId),
    eq(drafts.revision, revision),
    isNull(drafts.createdExerciseId)
  );
}

// No transaction stays open across AI calls. A crashed request's lease
// expires, and its unique claim can never finalize a replacement's work.
const available = or(
  isNull(drafts.approvalId),
  sql`${drafts.updatedAt} < now() - interval '10 minutes'`
);
const approvalActive = sql<boolean>`not (${available})`;

function draftTitle(text: string) {
  const firstLine =
    text
      .trim()
      .split(/[\n.!?]/u, 1)[0]
      ?.trim() || text.trim();
  return firstLine.length > 95
    ? `${firstLine.slice(0, 92).trimEnd()}…`
    : firstLine;
}

export async function createRequirementDraftFromIdea(
  creatorId: string,
  prompt: string
) {
  const [draft] = await db
    .insert(drafts)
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
      title: draftTitle(prompt),
    })
    .returning({ id: drafts.id });
  if (!draft) {
    throw new Error("No se pudo guardar el borrador. Inténtalo de nuevo.");
  }
  return draft;
}

export function findRequirementDraft(id: string, creatorId: string) {
  return db.query.exerciseRequirementDrafts.findFirst({
    extras: { approving: approvalActive.as("approving") },
    where: and(eq(drafts.id, id), eq(drafts.creatorId, creatorId)),
  });
}

export async function listRequirementDrafts(creatorId: string, page = 1) {
  const size = 20;
  const rows = await db
    .select({
      id: drafts.id,
      title: drafts.title,
      updatedAt: drafts.updatedAt,
      revision: drafts.revision,
      status: sql<
        typeof drafts.$inferSelect.status | "approving"
      >`case when ${approvalActive} then 'approving' else ${drafts.status} end`,
    })
    .from(drafts)
    .where(
      and(eq(drafts.creatorId, creatorId), isNull(drafts.createdExerciseId))
    )
    .orderBy(desc(drafts.updatedAt), desc(drafts.id))
    .limit(size + 1)
    .offset((page - 1) * size);
  return {
    hasMore: rows.length > size,
    items: rows.slice(0, size),
  };
}

async function updateDraft(
  version: OwnedDraft,
  changes:
    | Pick<typeof drafts.$inferInsert, "messages" | "status">
    | { title: string }
) {
  const [draft] = await db
    .update(drafts)
    .set({
      ...changes,
      approvalId: null,
      revision: sql`${drafts.revision} + 1`,
    })
    .where(and(currentDraft(version), available))
    .returning({ revision: drafts.revision, status: drafts.status });
  if (!draft) {
    throw exerciseErrors.DRAFT_CONFLICT();
  }
  return draft;
}

export function saveRequirementDraft(
  version: OwnedDraft,
  messages: ExerciseRefinementMessage[]
) {
  return updateDraft(version, {
    messages,
    status: getDraftStep(messages).type,
  });
}

export function renameDraft(version: OwnedDraft, title: string) {
  return updateDraft(version, { title });
}

export async function removeRequirementDraft(version: OwnedDraft) {
  const [removed] = await db
    .delete(drafts)
    .where(and(currentDraft(version), available))
    .returning({ id: drafts.id });
  if (!removed) {
    throw exerciseErrors.DRAFT_CONFLICT();
  }
}

export async function createFromDraft(
  version: OwnedDraft,
  prompt: string,
  prepare: () => Promise<
    Omit<typeof exercises.$inferInsert, "creatorId" | "id">
  >
) {
  const approvalId = randomUUID();
  const [claim] = await db
    .update(drafts)
    .set({ approvalId, updatedAt: sql`now()` })
    .where(and(currentDraft(version), available))
    .returning({ id: drafts.id });
  if (!claim) {
    throw exerciseErrors.DRAFT_CONFLICT();
  }
  const ownedClaim = and(
    currentDraft(version),
    eq(drafts.approvalId, approvalId)
  );
  try {
    const values = await prepare();
    return await db.transaction(async (tx) => {
      const [exercise] = await tx
        .insert(exercises)
        .values({ ...values, creatorId: version.creatorId })
        .returning({ id: exercises.id, slug: exercises.slug });
      await tx.insert(exerciseChatGeneration).values({
        exerciseId: exercise.id,
        prompt,
        status: "PENDING",
        userId: version.creatorId,
      });
      const [linked] = await tx
        .update(drafts)
        .set({ createdExerciseId: exercise.id, approvalId: null })
        .where(ownedClaim)
        .returning({ id: drafts.id });
      if (!linked) {
        throw exerciseErrors.DRAFT_CONFLICT();
      }
      return exercise;
    });
  } catch (error) {
    await db.update(drafts).set({ approvalId: null }).where(ownedClaim);
    throw error;
  }
}
