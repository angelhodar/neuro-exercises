"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { formatExerciseBrief } from "@/lib/ai/agents/common/exercise-brief";
import { generateRefinement } from "@/lib/ai/agents/refiner/agent";
import {
  applyRefinementAction,
  getDraftStep,
} from "@/lib/ai/agents/refiner/brief-approval";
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
import { getExerciseById } from "@/lib/exercises/catalog";
import {
  createFromDraft,
  createRequirementDraftFromIdea,
  findRequirementDraft,
  removeRequirementDraft,
  renameDraft,
  saveRequirementDraft,
} from "@/lib/exercises/requirement-drafts";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";
import { recordFailure } from "@/lib/logs/failures";
import { withEvlogServerAction } from "@/lib/logs/server-action";
import {
  draftVersionSchema,
  refinementRequestSchema,
  renameDraftSchema,
} from "@/lib/schemas/exercise-refinement";
import type {
  DraftVersion,
  RefinementRequest,
  RenameDraft,
} from "@/lib/schemas/exercise-refinement";
import {
  exerciseIdeaSchema,
  updateExerciseSchema,
} from "@/lib/schemas/exercises";
import type { UpdateExerciseSchema } from "@/lib/schemas/exercises";
import { uploadBlobPathname } from "@/lib/storage/server";

// Función para subir thumbnail manualmente
async function uploadThumbnail(
  file: File,
  slug: string
): Promise<string | null> {
  try {
    const fileName = `thumbnails/${slug}.${file.name.split(".").pop()}`;
    return await uploadBlobPathname(fileName, file);
  } catch {
    getRequestLogger().set({ assets: { thumbnailFailed: true } });
    return null;
  }
}

export const createRequirementDraft = withEvlogServerAction(
  "exercise.draft_create",
  exerciseErrors.CREATE_FAILED,
  async (prompt: string) => {
    const user = await requireAuth();
    const idea = exerciseIdeaSchema.parse({ prompt });
    const data = await createRequirementDraftFromIdea(user.id, idea.prompt);
    return { data, ok: true as const };
  }
);

export const refineRequirementDraft = withEvlogServerAction(
  "exercise.refine",
  exerciseErrors.REFINEMENT_FAILED,
  async (input: RefinementRequest) => {
    const { id: creatorId } = await requireAuth();
    const parsed = refinementRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw exerciseErrors.INVALID_REFINEMENT_REQUEST();
    }
    const { draftId, revision, action } = parsed.data;
    const draft = await findRequirementDraft(draftId, creatorId);
    if (!draft) {
      throw exerciseErrors.DRAFT_NOT_FOUND();
    }
    if (
      draft.createdExerciseId ||
      draft.revision !== revision ||
      draft.approving
    ) {
      throw exerciseErrors.DRAFT_CONFLICT();
    }
    const messages = applyRefinementAction(draft.messages, action);
    if (!messages) {
      throw exerciseErrors.INVALID_REFINEMENT_REQUEST();
    }
    const version = { creatorId, draftId, revision };
    const log = getRequestLogger();
    log.set({ draft: { id: draftId, revision }, stage: "save_turn" });
    const saved = await saveRequirementDraft(version, messages);
    // Refresh from storage even if generation fails after accepting an answer.
    revalidatePath(`/dashboard/exercises/create/${draftId}`);
    if (saved.status === "question") {
      return { ok: true as const, revision: saved.revision };
    }
    log.set({ draft: { revision: saved.revision }, stage: "generate" });
    const response = await generateRefinement(
      messages,
      creatorId,
      saved.revision
    );
    if (getDraftStep([response]).type === "interrupted") {
      throw exerciseErrors.REFINEMENT_FAILED();
    }
    log.set({ stage: "save_response" });
    const completed = await saveRequirementDraft(
      { ...version, revision: saved.revision },
      [...messages, response]
    );
    return { ok: true as const, revision: completed.revision };
  }
);

export const renameRequirementDraft = withEvlogServerAction(
  "exercise.draft_rename",
  exerciseErrors.UPDATE_FAILED,
  async (input: RenameDraft) => {
    const user = await requireAuth();
    const { title, ...version } = renameDraftSchema.parse(input);
    await renameDraft({ ...version, creatorId: user.id }, title);
    revalidatePath("/dashboard/exercises/create");
    return { ok: true as const };
  }
);

export const deleteRequirementDraft = withEvlogServerAction(
  "exercise.draft_delete",
  exerciseErrors.DRAFT_DELETE_FAILED,
  async (data: DraftVersion) => {
    const user = await requireAuth();
    await removeRequirementDraft({
      ...draftVersionSchema.parse(data),
      creatorId: user.id,
    });
    revalidatePath("/dashboard/exercises/create");
    return { ok: true as const };
  }
);

export const approveRequirementDraft = withEvlogServerAction(
  "exercise.create",
  exerciseErrors.CREATE_FAILED,
  async (data: DraftVersion) => {
    const user = await requireAuth();
    const version = { ...draftVersionSchema.parse(data), creatorId: user.id };
    const draft = await findRequirementDraft(version.draftId, user.id);
    if (!draft || draft.revision !== version.revision) {
      throw exerciseErrors.DRAFT_CONFLICT();
    }
    if (draft.createdExerciseId) {
      const existing = await getExerciseById(draft.createdExerciseId);
      if (!existing) {
        throw exerciseErrors.NOT_FOUND();
      }
      return {
        data: { id: existing.id, slug: existing.slug },
        ok: true as const,
      };
    }
    const step = getDraftStep(draft.messages);
    if (step.type !== "proposal") {
      throw exerciseErrors.DRAFT_NOT_READY();
    }
    const prompt = formatExerciseBrief(step.brief.input.brief);
    const created = await createFromDraft(version, prompt, async () => {
      const { thumbnailPrompt, audioPrompt, ...metadata } =
        await generateExerciseData(prompt);
      const [thumbnailUrl, audioInstructions] = await Promise.all([
        generateThumbnail(thumbnailPrompt, metadata.slug),
        generateAudioInstructions(audioPrompt, metadata.slug),
      ]);
      return { ...metadata, thumbnailUrl, audioInstructions };
    });
    revalidatePath("/dashboard");
    return { data: created, ok: true as const };
  }
);

export const updateExercise = withEvlogServerAction(
  "exercise.update",
  exerciseErrors.UPDATE_FAILED,
  async (data: UpdateExerciseSchema) => {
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
      return recordFailure(exerciseErrors.NOT_FOUND());
    }
    const user = await requireAuth();
    assertCanEditExercise(exercise, user);

    // Si se proporciona un archivo, subirlo
    if (file) {
      thumbnailUrl = await uploadThumbnail(file, exercise.slug);
    }
    // Si no hay archivo pero hay un thumbnailPrompt, generar nueva miniatura
    else if (thumbnailPrompt) {
      thumbnailUrl = await generateThumbnail(thumbnailPrompt, exercise.slug);
    }

    // Si se proporciona audioPrompt, generar nuevo audio
    if (audioPrompt) {
      audioInstructions = await generateAudioInstructions(
        audioPrompt,
        exercise.slug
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
      : recordFailure(exerciseErrors.UPDATE_FAILED());
  }
);
