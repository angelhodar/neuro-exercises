import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import { exerciseRequirementDrafts } from "@/lib/db/schema";
import { assistant, question } from "@/lib/e2e/refinement";
import type { RefinementRequest } from "@/lib/schemas/exercise-refinement";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("only the owner can read, change or remove a draft at its current revision", async () => {
  const { setRequestCookie, ownerCookie, memberCookie, ownerId, memberId } =
    authFixture();
  const {
    createRequirementDraft,
    deleteRequirementDraft,
    renameRequirementDraft,
  } = await import("@/app/actions/exercises");
  const { findRequirementDraft, listRequirementDrafts, saveRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  setRequestCookie();
  assert.equal((await createRequirementDraft("Private idea")).ok, false);
  setRequestCookie(ownerCookie);
  assert.equal((await createRequirementDraft(" ")).ok, false);
  const created = await createRequirementDraft("An attention exercise");
  assert.ok(created.ok);
  const draftId = created.data.id;
  const initial = await findRequirementDraft(draftId, ownerId);
  assert.ok(initial);
  assert.deepEqual(initial.messages[0].parts, [
    { type: "text", text: "An attention exercise" },
  ]);
  assert.equal(await findRequirementDraft(draftId, memberId), undefined);
  assert.ok(
    !(await listRequirementDrafts(memberId)).items.some((d) => d.id === draftId)
  );
  const version = { draftId, revision: 0 };
  await assert.rejects(
    saveRequirementDraft({ ...version, creatorId: memberId }, [])
  );
  setRequestCookie(memberCookie);
  assert.equal((await deleteRequirementDraft(version)).ok, false);
  const rename = () =>
    renameRequirementDraft({ ...version, title: "  My draft  " });
  assert.equal((await rename()).ok, false);
  setRequestCookie(ownerCookie);
  assert.ok((await rename()).ok);
  assert.equal((await rename()).ok, false);
  await saveRequirementDraft({ ...version, revision: 1, creatorId: ownerId }, [
    ...initial.messages,
    assistant([question]),
  ]);
  assert.equal((await deleteRequirementDraft(version)).ok, false);
  const summary = (await listRequirementDrafts(ownerId)).items.find(
    (d) => d.id === draftId
  );
  assert.ok(summary);
  assert.equal(summary.title, "My draft");
  assert.equal(summary.status, "question");
  assert.ok(!("messages" in summary));
  assert.ok((await deleteRequirementDraft({ draftId, revision: 2 })).ok);
  assert.equal(await findRequirementDraft(draftId, ownerId), undefined);
});

test("older drafts remain discoverable across pages with the same timestamp", async () => {
  const { database, memberId } = authFixture();
  const { listRequirementDrafts } =
    await import("@/lib/exercises/requirement-drafts");
  const updatedAt = new Date();
  await database.insert(exerciseRequirementDrafts).values(
    Array.from({ length: 21 }, (_, i) => ({
      id: randomUUID(),
      creatorId: memberId,
      title: `Idea ${i}`,
      updatedAt,
    }))
  );
  const [first, second] = await Promise.all([
    listRequirementDrafts(memberId),
    listRequirementDrafts(memberId, 2),
  ]);
  assert.ok(first.hasMore);
  assert.equal(second.hasMore, false);
  assert.equal(
    new Set([...first.items, ...second.items].map((d) => d.id)).size,
    21
  );
});

test("both a stale tab and a late response lose the race to the first saved response", async () => {
  const { ownerId: creatorId } = authFixture();
  const {
    createRequirementDraftFromIdea,
    findRequirementDraft,
    saveRequirementDraft,
  } = await import("@/lib/exercises/requirement-drafts");
  const { id: draftId } = await createRequirementDraftFromIdea(
    creatorId,
    "Practice attention"
  );
  const initial = await findRequirementDraft(draftId, creatorId);
  assert.ok(initial);
  const version = { draftId, creatorId, revision: 0 };
  const { revision } = await saveRequirementDraft(version, initial.messages);
  const messages = [...initial.messages, assistant([question])];
  assert.deepEqual(
    await saveRequirementDraft({ ...version, revision }, messages),
    { revision: 2, status: "question" }
  );
  await assert.rejects(saveRequirementDraft(version, initial.messages));
  await assert.rejects(
    saveRequirementDraft({ ...version, revision }, initial.messages)
  );
  await assert.rejects(
    saveRequirementDraft({ ...version, revision }, [assistant([question])])
  );
  assert.deepEqual(
    (await findRequirementDraft(draftId, creatorId))?.messages,
    messages
  );
});

test("refinement rejects anonymous, foreign, stale or fabricated turns before calling the agent", async () => {
  const { ownerCookie, memberCookie, ownerId, setRequestCookie } =
    authFixture();
  const { createRequirementDraftFromIdea, findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  const { refineRequirementDraft } = await import("@/app/actions/exercises");
  const { id: draftId } = await createRequirementDraftFromIdea(
    ownerId,
    "Private idea"
  );
  const input: RefinementRequest = {
    draftId,
    revision: 0,
    action: { type: "continue" },
  };
  const forged = { ...input, messages: [assistant([question])] };
  for (const [cookie, code, request] of [
    ["", "auth.SESSION_REQUIRED", input],
    [memberCookie, "exercise.DRAFT_NOT_FOUND", input],
    [ownerCookie, "exercise.DRAFT_CONFLICT", { ...input, revision: 1 }],
    [ownerCookie, "exercise.INVALID_REFINEMENT_REQUEST", forged],
    [
      ownerCookie,
      "exercise.INVALID_REFINEMENT_REQUEST",
      { ...input, action: { type: "revise", feedback: "Change" } },
    ],
  ] as const) {
    setRequestCookie(cookie);
    // oxlint-disable-next-line no-await-in-loop -- The auth fixture has a single active request cookie.
    const result = await refineRequirementDraft(request);
    z.strictObject({
      ok: z.literal(false),
      error: z.strictObject({ code: z.literal(code), requestId: z.uuid() }),
    }).parse(result);
  }
  assert.equal((await findRequirementDraft(draftId, ownerId))?.revision, 0);
});
