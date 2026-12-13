import assert from "node:assert/strict";
import { test } from "node:test";
import { formatExerciseBrief } from "@/lib/ai/agents/common/exercise-brief";
import { exerciseChatGeneration } from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { replaceModule } from "@/tests/support/integration/replace-module";
import { assistant, brief, proposal } from "@/tests/support/refinement";

const authFixture = setupAuth();

test("approval starts one generation from the saved brief, never the submitted replacement", async (t) => {
  const { database, ownerCookie, ownerId, setRequestCookie } = authFixture();
  const prompts: string[] = [];
  replaceModule(t, "./lib/ai/exercise-metadata.ts", {
    generateExerciseData(prompt: string) {
      prompts.push(prompt);
      return Promise.resolve({ displayName: "Attention", slug: "attention" });
    },
    generateThumbnail: () => Promise.resolve(null),
    generateAudioInstructions: () => Promise.resolve(null),
  });
  const { createExercise, createRequirementDraft } =
    await import("@/app/actions/exercises");
  const { saveRequirementDraftTurn } =
    await import("@/lib/exercises/requirement-drafts");
  setRequestCookie(ownerCookie);
  const draft = await createRequirementDraft("Practice attention");
  assert.ok(draft.ok);
  const { id } = draft.data;
  const approve = (draftRevision: number) =>
    createExercise({
      brief: { ...brief, summary: "Unapproved replacement" },
      draftId: id,
      draftRevision,
    });
  const pending = await approve(0);
  assert.ok(!pending.ok);
  assert.equal(pending.error.code, "exercise.DRAFT_NOT_READY");
  await saveRequirementDraftTurn({
    id,
    creatorId: ownerId,
    revision: 0,
    messages: [assistant([proposal])],
  });
  const stale = await approve(0);
  assert.ok(!stale.ok);
  assert.equal(stale.error.code, "exercise.DRAFT_CONFLICT");
  assert.deepEqual(prompts, []);

  const saved = await approve(1);
  assert.ok(saved.ok);
  const retry = await approve(1);
  assert.ok(retry.ok);
  assert.equal(retry.data.id, saved.data.id);
  const prompt = formatExerciseBrief(brief);
  assert.deepEqual(prompts, [prompt]);
  const { exerciseId, prompt: text, status, userId } = exerciseChatGeneration;
  assert.deepEqual(
    await database
      .select({ exerciseId, prompt: text, status, userId })
      .from(exerciseChatGeneration),
    [{ exerciseId: saved.data.id, prompt, status: "PENDING", userId: ownerId }]
  );
});
