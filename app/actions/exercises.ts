"use server";

import { eq } from "drizzle-orm";
import type { RequestLogger } from "evlog";
import { revalidatePath } from "next/cache";
import { formatExerciseBrief } from "@/lib/ai/agents/common/exercise-brief";
import { getBriefApproval } from "@/lib/ai/agents/refiner/brief-approval";
import {
  generateAudioInstructions,
  generateExerciseData,
  generateThumbnail,
} from "@/lib/ai/exercise-metadata";
import { assertCanEditExercise } from "@/lib/auth/can-edit-exercise";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import type { Exercise } from "@/lib/db/schema";
import { exercises } from "@/lib/db/schema";
import { exerciseErrors } from "@/lib/errors/catalog";
import { recordFailure, runServerAction } from "@/lib/evlog";
import { getExerciseById } from "@/lib/exercises/catalog";
import { createExerciseGeneration } from "@/lib/exercises/generations";
import {
  createRequirementDraftFromIdea,
  findRequirementDraft,
  linkRequirementDraftToExercise,
} from "@/lib/exercises/requirement-drafts";
import {
  createExerciseSchema,
  exerciseIdeaSchema,
  registerExerciseSchema,
  updateExerciseSchema,
} from "@/lib/schemas/exercises";
import type {
  CreateExerciseSchema,
  RegisterExerciseSchema,
  UpdateExerciseSchema,
} from "@/lib/schemas/exercises";
import { uploadBlobPathname } from "@/lib/storage/server";

// Función para subir thumbnail manualmente
async function uploadThumbnail(
  file: File,
  slug: string,
  log: RequestLogger
): Promise<string | null> {
  try {
    const fileName = `thumbnails/${slug}.${file.name.split(".").pop()}`;
    return await uploadBlobPathname(fileName, file);
  } catch {
    log.set({ assets: { thumbnailFailed: true } });
    return null;
  }
}

export async function createRequirementDraft(prompt: string) {
  return await runServerAction(
    "exercise.draft_create",
    exerciseErrors.CREATE_FAILED,
    async (log) => {
      const user = await requireAuth(undefined, log);
      const idea = exerciseIdeaSchema.parse({ prompt });
      const data = await createRequirementDraftFromIdea(user.id, idea.prompt);
      return { data, ok: true as const };
    }
  );
}

export async function createExercise(data: CreateExerciseSchema) {
  return await runServerAction(
    "exercise.create",
    exerciseErrors.CREATE_FAILED,
    async (log) => {
      const parsed = createExerciseSchema.parse(data);
      const user = await requireAuth(undefined, log);
      let { brief } = parsed;
      if (parsed.draftId) {
        const draft = await findRequirementDraft(parsed.draftId, user.id);
        if (!draft || draft.revision !== parsed.draftRevision) {
          return recordFailure(log, exerciseErrors.DRAFT_CONFLICT());
        }
        if (draft.createdExerciseId) {
          const existing = await getExerciseById(draft.createdExerciseId);
          return existing
            ? { data: existing, ok: true as const }
            : recordFailure(log, exerciseErrors.NOT_FOUND());
        }
        const { approvableBrief } = getBriefApproval(draft.messages);
        if (!approvableBrief) {
          return recordFailure(log, exerciseErrors.DRAFT_NOT_READY());
        }
        ({ brief } = approvableBrief.input);
      }
      const prompt = formatExerciseBrief(brief);

      const generatedData = await generateExerciseData(prompt, log);

      const [thumbnail, audioInstructions] = await Promise.all([
        generateThumbnail(
          generatedData.thumbnailPrompt,
          generatedData.slug,
          log
        ),
        generateAudioInstructions(
          generatedData.audioPrompt,
          generatedData.slug,
          log
        ),
      ]);

      const [created] = await db
        .insert(exercises)
        .values({
          ...generatedData,
          audioInstructions,
          creatorId: user.id,
          thumbnailUrl: thumbnail,
        })
        .returning();

      // The first Harness turn starts from the specification approved by the user.
      if (created) {
        await createExerciseGeneration({
          exerciseId: created.id,
          prompt,
        });
        if (parsed.draftId) {
          await linkRequirementDraftToExercise(
            parsed.draftId,
            user.id,
            created.id
          );
        }
      }

      revalidatePath("/dashboard");
      return created
        ? { data: created, ok: true as const }
        : recordFailure(log, exerciseErrors.CREATE_FAILED());
    }
  );
}

export async function registerExercise(data: RegisterExerciseSchema) {
  return await runServerAction(
    "exercise.register",
    exerciseErrors.REGISTER_FAILED,
    async (log) => {
      const parsed = registerExerciseSchema.parse(data);
      const user = await requireAuth(undefined, log);
      const { slug, displayName, description, tags, thumbnailPrompt, file } =
        parsed;

      let thumbnailUrl: string | null = null;

      if (file) {
        thumbnailUrl = await uploadThumbnail(file, slug, log);
      } else if (thumbnailPrompt) {
        thumbnailUrl = await generateThumbnail(thumbnailPrompt, slug, log);
      }

      const [created] = await db
        .insert(exercises)
        .values({
          creatorId: user.id,
          description: description || null,
          displayName,
          slug,
          tags,
          thumbnailUrl,
        })
        .returning();

      revalidatePath("/dashboard");
      return created
        ? { data: created, ok: true as const }
        : recordFailure(log, exerciseErrors.REGISTER_FAILED());
    }
  );
}

export async function updateExercise(data: UpdateExerciseSchema) {
  return await runServerAction(
    "exercise.update",
    exerciseErrors.UPDATE_FAILED,
    async (log) => {
      const parsed = updateExerciseSchema.parse(data);
      const {
        id,
        displayName,
        description,
        tags,
        thumbnailPrompt,
        file,
        audioPrompt,
      } = parsed;

      let thumbnailUrl: string | null = null;
      let audioInstructions: string | null = null;

      // Obtener el ejercicio actual para usar su slug
      const exercise = await getExerciseById(id);
      if (!exercise) {
        return recordFailure(log, exerciseErrors.NOT_FOUND());
      }
      const user = await requireAuth(undefined, log);
      assertCanEditExercise(exercise, user);

      // Si se proporciona un archivo, subirlo
      if (file) {
        thumbnailUrl = await uploadThumbnail(file, exercise.slug, log);
      }
      // Si no hay archivo pero hay un thumbnailPrompt, generar nueva miniatura
      else if (thumbnailPrompt) {
        thumbnailUrl = await generateThumbnail(
          thumbnailPrompt,
          exercise.slug,
          log
        );
      }

      // Si se proporciona audioPrompt, generar nuevo audio
      if (audioPrompt) {
        audioInstructions = await generateAudioInstructions(
          audioPrompt,
          exercise.slug,
          log
        );
      }

      const updateData: Partial<Exercise> = {
        description,
        displayName,
        tags,
        updatedAt: new Date(),
      };

      // Solo actualizar thumbnailUrl si se generó o subió una nueva
      if (thumbnailUrl) {
        updateData.thumbnailUrl = thumbnailUrl;
      }

      // Solo actualizar audioInstructions si se generó un nuevo audio
      if (audioInstructions) {
        updateData.audioInstructions = audioInstructions;
      }

      const [updated] = await db
        .update(exercises)
        .set(updateData)
        .where(eq(exercises.id, id))
        .returning();

      revalidatePath("/dashboard");
      return updated
        ? { data: updated, ok: true as const }
        : recordFailure(log, exerciseErrors.UPDATE_FAILED());
    }
  );
}
