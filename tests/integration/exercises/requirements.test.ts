import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import { exerciseRequirementDrafts } from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { assistant, question } from "@/tests/support/refinement";

const authFixture = setupAuth();

test("only the owner can read, change or remove a draft at its current revision", async () => {
  const { setRequestCookie, ownerCookie, memberCookie, ownerId, memberId } =
    authFixture();
  const { createRequirementDraft, deleteRequirementDraft } =
    await import("@/app/actions/exercises");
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
  setRequestCookie(ownerCookie);
  await saveRequirementDraft({ ...version, creatorId: ownerId }, [
    ...initial.messages,
    assistant([question]),
  ]);
  assert.equal((await deleteRequirementDraft(version)).ok, false);
  assert.equal(
    (await listRequirementDrafts(ownerId)).items.find((d) => d.id === draftId)
      ?.status,
    "question"
  );
  assert.ok((await deleteRequirementDraft({ draftId, revision: 1 })).ok);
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
  const revision = await saveRequirementDraft(version, initial.messages);
  const messages = [...initial.messages, assistant([question])];
  assert.equal(
    await saveRequirementDraft({ ...version, revision }, messages),
    2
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
  const { ownerCookie, memberCookie, ownerId } = authFixture();
  const { createRequirementDraftFromIdea, findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  const { POST } = await import("@/app/api/exercise-refinement/route");
  const { id: draftId } = await createRequirementDraftFromIdea(
    ownerId,
    "Private idea"
  );
  const cases = [
    { cookie: "", status: 401, code: "auth.SESSION_REQUIRED" },
    { cookie: memberCookie, status: 404, code: "exercise.DRAFT_NOT_FOUND" },
    {
      cookie: ownerCookie,
      status: 409,
      code: "exercise.DRAFT_CONFLICT",
      extra: { revision: 1 },
    },
    {
      cookie: ownerCookie,
      status: 400,
      code: "exercise.INVALID_REFINEMENT_REQUEST",
      extra: { messages: [assistant([question])] },
    },
    {
      cookie: ownerCookie,
      status: 400,
      code: "exercise.INVALID_REFINEMENT_REQUEST",
      extra: { action: { type: "revise", feedback: "Change" } },
    },
  ];
  await Promise.all(
    cases.map(async ({ cookie, status, code, extra }) => {
      const response = await POST(
        new Request("http://localhost:3000/api/exercise-refinement", {
          body: JSON.stringify({
            draftId,
            revision: 0,
            action: { type: "continue" },
            ...extra,
          }),
          headers: { "content-type": "application/json", cookie },
          method: "POST",
        })
      );
      assert.equal(response.status, status);
      z.strictObject({
        error: z.strictObject({ code: z.literal(code), requestId: z.uuid() }),
      }).parse(await response.json());
    })
  );
  assert.equal((await findRequirementDraft(draftId, ownerId))?.revision, 0);
});
