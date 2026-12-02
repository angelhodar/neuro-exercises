"use server";

import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { exerciseTemplateItems, exerciseTemplates } from "@/lib/db/schema";
import type {
  NewExerciseTemplate,
  NewExerciseTemplateItem,
} from "@/lib/db/schema";
import { reuseErrors } from "@/lib/errors/catalog";
import { runServerAction } from "@/lib/evlog";

export async function getExerciseTemplates() {
  const templates = await db.query.exerciseTemplates.findMany({
    orderBy: (template) => template.createdAt,
    with: {
      creator: {
        columns: {
          email: true,
          id: true,
          name: true,
        },
      },
      exerciseTemplateItems: {
        orderBy: (item) => item.position,
        with: {
          exercise: {
            columns: {
              displayName: true,
              id: true,
              slug: true,
              tags: true,
              thumbnailUrl: true,
            },
          },
        },
      },
    },
  });

  return templates;
}

type CreateExerciseTemplateItemProps = Omit<
  NewExerciseTemplateItem,
  "templateId"
>;
type CreateExerciseTemplateProps = Pick<
  NewExerciseTemplate,
  "title" | "description"
> & { items: CreateExerciseTemplateItemProps[] };

export async function createExerciseTemplate(
  newTemplate: CreateExerciseTemplateProps
) {
  return await runServerAction(
    "template.create",
    reuseErrors.SAVE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);
      const data = await db.transaction(async (tx) => {
        const [template] = await tx
          .insert(exerciseTemplates)
          .values({
            creatorId: user.id,
            description: newTemplate.description || null,
            title: newTemplate.title,
          })
          .returning();

        if (!template) {
          throw reuseErrors.SAVE_FAILED();
        }

        const itemsToInsert = newTemplate.items.map((item) => ({
          config: item.config,
          exerciseId: item.exerciseId,
          position: item.position,
          templateId: template.id,
        }));

        await tx.insert(exerciseTemplateItems).values(itemsToInsert);

        return template;
      });
      return { data, ok: true as const };
    }
  );
}
