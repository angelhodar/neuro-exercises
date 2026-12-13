import assert from "node:assert/strict";
import { test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { formatExerciseBrief } from "@/lib/ai/agents/common/exercise-brief";
import {
  exerciseChatGeneration,
  exerciseRequirementDrafts,
  exercises,
} from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { replaceModule } from "@/tests/support/integration/replace-module";
import { assistant, brief, proposal } from "@/tests/support/refinement";

const authFixture = setupAuth();

test(
  "approval reserves the saved brief before starting exactly one generation",
  { timeout: 10_000 },
  async (t) => {
    const { database, ownerCookie, memberCookie, ownerId, setRequestCookie } =
      authFixture();
    const prompts: string[] = [];
    const started = Promise.withResolvers<undefined>();
    const resume = Promise.withResolvers<undefined>();
    replaceModule(t, "./lib/ai/exercise-metadata.ts", {
      async generateExerciseData(prompt: string) {
        prompts.push(prompt);
        started.resolve(undefined);
        await resume.promise;
        return { displayName: "Attention", slug: "attention" };
      },
      generateThumbnail: () => Promise.resolve(null),
      generateAudioInstructions: () => Promise.resolve(null),
    });
    const {
      approveRequirementDraft,
      createRequirementDraft,
      deleteRequirementDraft,
    } = await import("@/app/actions/exercises");
    const {
      saveRequirementDraft,
      findRequirementDraft,
      listRequirementDrafts,
    } = await import("@/lib/exercises/requirement-drafts");
    setRequestCookie(ownerCookie);
    const draft = await createRequirementDraft("Practice attention");
    assert.ok(draft.ok);
    const { id } = draft.data;
    const approve = (revision: number) =>
      approveRequirementDraft({ draftId: id, revision });
    const version = { draftId: id, revision: 1, creatorId: ownerId };
    const forged = { draftId: id, revision: 1, brief };
    const pending = await approve(0);
    assert.ok(!pending.ok);
    assert.equal(pending.error.code, "exercise.DRAFT_NOT_READY");
    await saveRequirementDraft({ ...version, revision: 0 }, [
      assistant([proposal]),
    ]);
    assert.equal((await approveRequirementDraft(forged)).ok, false);
    setRequestCookie(memberCookie);
    assert.equal((await approve(1)).ok, false);
    setRequestCookie(ownerCookie);
    const stale = await approve(0);
    assert.ok(!stale.ok);
    assert.equal(stale.error.code, "exercise.DRAFT_CONFLICT");
    assert.deepEqual(prompts, []);

    const first = approve(1);
    await started.promise;
    const competing = await approve(1);
    assert.ok(!competing.ok);
    assert.equal(competing.error.code, "exercise.DRAFT_CONFLICT");
    await assert.rejects(saveRequirementDraft(version, []));
    assert.equal(
      (await deleteRequirementDraft({ draftId: id, revision: 1 })).ok,
      false
    );
    assert.equal(
      (await listRequirementDrafts(ownerId)).items[0].status,
      "approving"
    );
    resume.resolve(undefined);
    const saved = await first;
    assert.ok(saved.ok);
    const retry = await approve(1);
    assert.ok(retry.ok);
    assert.equal(retry.data.id, saved.data.id);
    assert.ok(
      !(await listRequirementDrafts(ownerId)).items.some(
        (item) => item.id === id
      )
    );
    await assert.rejects(saveRequirementDraft(version, []));
    const prompt = formatExerciseBrief(brief);
    assert.deepEqual(prompts, [prompt]);
    const { exerciseId, prompt: text, status, userId } = exerciseChatGeneration;
    assert.deepEqual(
      await database
        .select({ exerciseId, prompt: text, status, userId })
        .from(exerciseChatGeneration)
        .where(eq(exerciseId, saved.data.id)),
      [
        {
          exerciseId: saved.data.id,
          prompt,
          status: "PENDING",
          userId: ownerId,
        },
      ]
    );
    await database.delete(exercises).where(eq(exercises.id, saved.data.id));
    assert.equal(await findRequirementDraft(id, ownerId), undefined);
  }
);

test("failed generation insertion rolls back the exercise and releases the draft for retry", async () => {
  const { database, ownerId } = authFixture();
  const {
    createFromDraft,
    createRequirementDraftFromIdea,
    findRequirementDraft,
    saveRequirementDraft,
  } = await import("@/lib/exercises/requirement-drafts");
  const { id } = await createRequirementDraftFromIdea(ownerId, "Rollback");
  const version = { creatorId: ownerId, draftId: id, revision: 1 };
  await saveRequirementDraft({ ...version, revision: 0 }, [
    assistant([proposal]),
  ]);
  const create = () =>
    createFromDraft(version, formatExerciseBrief(brief), () =>
      Promise.resolve({ displayName: "Rollback", slug: "rollback" })
    );
  await database.execute(
    sql`ALTER TABLE ${exerciseChatGeneration} ADD CONSTRAINT force_failure CHECK (false) NOT VALID`
  );
  try {
    await assert.rejects(create());
    assert.equal(
      (
        await database
          .select()
          .from(exercises)
          .where(eq(exercises.slug, "rollback"))
      ).length,
      0
    );
    const stored = await findRequirementDraft(id, ownerId);
    assert.equal(stored?.approvalId, null);
    assert.equal(stored?.createdExerciseId, null);
  } finally {
    await database.execute(
      sql`ALTER TABLE ${exerciseChatGeneration} DROP CONSTRAINT force_failure`
    );
  }
  const result = await create();
  assert.equal(
    (await findRequirementDraft(id, ownerId))?.createdExerciseId,
    result.id
  );
});

test("an expired approval cannot commit after another tab takes over", async () => {
  const { database, ownerId } = authFixture();
  const {
    createFromDraft,
    createRequirementDraftFromIdea,
    findRequirementDraft,
    saveRequirementDraft,
  } = await import("@/lib/exercises/requirement-drafts");
  const { id } = await createRequirementDraftFromIdea(
    ownerId,
    "Interrupted approval"
  );
  const version = { creatorId: ownerId, draftId: id, revision: 1 };
  await saveRequirementDraft({ ...version, revision: 0 }, [
    assistant([proposal]),
  ]);
  const prompt = formatExerciseBrief(brief);
  const old = createFromDraft(version, prompt, async () => {
    await database
      .update(exerciseRequirementDrafts)
      .set({ updatedAt: sql`now() - interval '1 hour'` })
      .where(eq(exerciseRequirementDrafts.id, id));
    await createFromDraft(version, prompt, () =>
      Promise.resolve({ displayName: "New", slug: "new-approval" })
    );
    return { displayName: "Old", slug: "old-approval" };
  });
  await assert.rejects(old, { code: "exercise.DRAFT_CONFLICT" });
  const linked = await findRequirementDraft(id, ownerId);
  const [winner] = await database
    .select()
    .from(exercises)
    .where(eq(exercises.slug, "new-approval"));
  assert.equal(linked?.createdExerciseId, winner.id);
  assert.deepEqual(
    await database
      .select()
      .from(exercises)
      .where(eq(exercises.slug, "old-approval")),
    []
  );
});
