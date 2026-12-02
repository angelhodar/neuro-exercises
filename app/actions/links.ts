"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import type { NewExerciseLink } from "@/lib/db/schema";
import { exerciseLinks, exerciseResults } from "@/lib/db/schema";
import { reuseErrors } from "@/lib/errors/catalog";
import { recordFailure, runServerAction } from "@/lib/evlog";

function generateSecureToken(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}

type CreateExerciseLink = Pick<NewExerciseLink, "targetUserId" | "templateId">;

export async function createExerciseLink(link: CreateExerciseLink) {
  return await runServerAction(
    "link.create",
    reuseErrors.SAVE_FAILED,
    async (log) => {
      const currentUser = await requireAuth(undefined, log);

      const [newLink] = await db
        .insert(exerciseLinks)
        .values({
          creatorId: currentUser.id,
          targetUserId: link.targetUserId,
          templateId: link.templateId,
          token: generateSecureToken(),
        })
        .returning();

      revalidatePath("/dashboard/links");

      return { data: newLink, ok: true as const };
    }
  );
}

export async function getUserExerciseLinks() {
  const currentUser = await requireAuth();

  const linksWithDetails = await db.query.exerciseLinks.findMany({
    orderBy: desc(exerciseLinks.createdAt),
    where: eq(exerciseLinks.creatorId, currentUser.id),
    with: {
      targetUser: {
        columns: {
          email: true,
          id: true,
          name: true,
        },
      },
      template: {
        columns: {
          description: true,
          id: true,
          title: true,
        },
        with: {
          exerciseTemplateItems: {
            orderBy: (item) => item.position,
            with: {
              exercise: {
                columns: {
                  displayName: true,
                  id: true,
                  slug: true,
                  tags: true,
                },
              },
            },
          },
        },
      },
    },
  });

  return linksWithDetails;
}

export async function deleteExerciseLink(linkId: number) {
  return await runServerAction(
    "link.delete",
    reuseErrors.SAVE_FAILED,
    async (log) => {
      const currentUser = await requireAuth(undefined, log);

      const link = await db
        .select({ id: exerciseLinks.id })
        .from(exerciseLinks)
        .where(
          and(
            eq(exerciseLinks.id, linkId),
            eq(exerciseLinks.creatorId, currentUser.id)
          )
        )
        .limit(1);

      if (!link.length) {
        return recordFailure(log, reuseErrors.LINK_NOT_FOUND());
      }

      await db.delete(exerciseLinks).where(eq(exerciseLinks.id, linkId));

      return { ok: true as const };
    }
  );
}

export async function getExerciseLinkByToken(token: string) {
  try {
    const linkWithDetails = await db.query.exerciseLinks.findFirst({
      where: eq(exerciseLinks.token, token),
      with: {
        creator: true,
        targetUser: true,
        template: {
          with: {
            exerciseTemplateItems: {
              with: {
                exercise: true,
                exerciseResults: true,
              },
            },
          },
        },
      },
    });

    return linkWithDetails || null;
  } catch {
    console.error("Shared exercise link unavailable");
    return null;
  }
}

export async function saveExerciseResults(
  linkId: number,
  exerciseItemId: number,
  results: object[]
) {
  return await runServerAction(
    "exercise.result_save",
    reuseErrors.SAVE_FAILED,
    async () => {
      await db.insert(exerciseResults).values({
        linkId,
        results,
        templateItemId: exerciseItemId,
      });
      return { ok: true as const };
    }
  );
}
