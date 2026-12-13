import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { assistant, question } from "@/tests/support/refinement";

const authFixture = setupAuth();

test("requirements drafts are private to their creator", async () => {
  const { setRequestCookie, ownerCookie, ownerId, memberId } = authFixture();

  const { createRequirementDraft } = await import("@/app/actions/exercises");
  const {
    findRequirementDraft,
    listRequirementDrafts,
    saveRequirementDraftTurn,
    saveRequirementDraftResponse,
  } = await import("@/lib/exercises/requirement-drafts");
  setRequestCookie();
  assert.equal((await createRequirementDraft("Private idea")).ok, false);
  setRequestCookie(ownerCookie);
  assert.equal((await createRequirementDraft(" ")).ok, false);
  const creation = await createRequirementDraft("An attention exercise");
  assert.ok(creation.ok);
  const { id } = creation.data;
  const initial = await findRequirementDraft(id, ownerId);
  assert.ok(initial);
  assert.equal(initial.revision, 0);
  assert.deepEqual(initial.messages[0].parts, [
    { type: "text", text: "An attention exercise" },
  ]);
  assert.ok(
    (await listRequirementDrafts(ownerId)).some((draft) => draft.id === id)
  );
  assert.equal(await findRequirementDraft(id, memberId), undefined);
  assert.ok(
    !(await listRequirementDrafts(memberId)).some((draft) => draft.id === id)
  );
  assert.equal(
    await saveRequirementDraftTurn({
      creatorId: memberId,
      id,
      messages: [],
      revision: 0,
    }),
    undefined
  );

  await assert.rejects(
    saveRequirementDraftResponse({
      creatorId: memberId,
      id,
      messages: [],
      revision: 0,
    })
  );
});

test("a stale tab or late response cannot overwrite a newer draft turn", async () => {
  const { ownerId: creatorId } = authFixture();
  const {
    createRequirementDraftFromIdea,
    findRequirementDraft,
    saveRequirementDraftTurn,
    saveRequirementDraftResponse,
  } = await import("@/lib/exercises/requirement-drafts");
  const { id } = await createRequirementDraftFromIdea(
    creatorId,
    "Practice attention"
  );
  const initial = await findRequirementDraft(id, creatorId);
  assert.ok(initial);
  const first = { id, creatorId, revision: 0, messages: initial.messages };
  assert.equal((await saveRequirementDraftTurn(first))?.revision, 1);
  const response = {
    ...first,
    revision: 1,
    messages: [...initial.messages, assistant([question])],
  };
  await saveRequirementDraftResponse(response);
  assert.equal(await saveRequirementDraftTurn(first), undefined);
  assert.deepEqual(
    (await findRequirementDraft(id, creatorId))?.messages,
    response.messages
  );
  const answered = [
    ...initial.messages,
    assistant([
      {
        ...question,
        output: { selected: ["Diez"] },
        state: "output-available",
      },
    ]),
  ];
  assert.equal(
    (await saveRequirementDraftTurn({ ...response, messages: answered }))
      ?.revision,
    2
  );
  await assert.rejects(saveRequirementDraftResponse(response));
  assert.deepEqual(
    (await findRequirementDraft(id, creatorId))?.messages,
    answered
  );
});

test("only the creator can link a draft and linked drafts cannot be edited", async () => {
  const { database, ownerId, memberId } = authFixture();
  const {
    createRequirementDraftFromIdea,
    findRequirementDraft,
    linkRequirementDraftToExercise,
    listRequirementDrafts,
    saveRequirementDraftTurn,
  } = await import("@/lib/exercises/requirement-drafts");
  const { id } = await createRequirementDraftFromIdea(
    ownerId,
    "Practice attention"
  );
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Draft exercise",
      slug: "draft-exercise",
    })
    .returning({ id: schema.exercises.id });
  await linkRequirementDraftToExercise(id, memberId, exercise.id);
  assert.equal(
    (await findRequirementDraft(id, ownerId))?.createdExerciseId,
    null
  );
  await linkRequirementDraftToExercise(id, ownerId, exercise.id);
  assert.equal(
    (await findRequirementDraft(id, ownerId))?.createdExerciseId,
    exercise.id
  );
  assert.ok(
    !(await listRequirementDrafts(ownerId)).some((draft) => draft.id === id)
  );
  assert.equal(
    await saveRequirementDraftTurn({
      creatorId: ownerId,
      id,
      messages: [],
      revision: 0,
    }),
    undefined
  );
});

test("requirements API rejects anonymous requests, foreign drafts, and stale revisions before calling the agent", async () => {
  const { setRequestCookie, ownerCookie, memberCookie, ownerId } =
    authFixture();

  const { createRequirementDraft } = await import("@/app/actions/exercises");
  const { POST } = await import("@/app/api/exercise-refinement/route");
  const { findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  setRequestCookie(ownerCookie);
  const creation = await createRequirementDraft("Private requirements");
  assert.ok(creation.ok);
  const { id } = creation.data;
  const draft = await findRequirementDraft(id, ownerId);
  assert.ok(draft);
  const { NextRequest } = await import("next/server");
  const request = (
    cookie: string,
    revision: number,
    messages = draft.messages
  ) =>
    new NextRequest("http://localhost:3000/api/exercise-refinement", {
      body: JSON.stringify({ draftId: id, messages, revision }),
      headers: { "content-type": "application/json", cookie },
      method: "POST",
    });
  const cases = [
    { code: "auth.SESSION_REQUIRED", cookie: "", revision: 0, status: 401 },
    {
      code: "exercise.DRAFT_NOT_FOUND",
      cookie: memberCookie,
      revision: 0,
      status: 404,
    },
    {
      code: "exercise.DRAFT_CONFLICT",
      cookie: ownerCookie,
      messages: [
        {
          id: "long-prompt",
          parts: [{ text: "x".repeat(250_001), type: "text" }],
          role: "user",
        },
      ] satisfies ExerciseRefinementMessage[],
      revision: 99,
      status: 409,
    },
  ];
  await Promise.all(
    cases.map(async ({ code, cookie, messages, revision, status }) => {
      const response = await POST(request(cookie, revision, messages));
      assert.equal(response.status, status);
      z.strictObject({
        error: z.strictObject({ code: z.literal(code), requestId: z.uuid() }),
      }).parse(await response.json());
    })
  );
  assert.equal((await findRequirementDraft(id, ownerId))?.revision, 0);
});
