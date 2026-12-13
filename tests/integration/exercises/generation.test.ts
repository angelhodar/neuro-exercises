import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";
import { replaceModule } from "@/tests/support/integration/replace-module";

const authFixture = setupAuth();

test("generation requests enforce authentication, validation, and exercise ownership", async (t) => {
  const {
    setRequestCookie,
    getHeaders,
    database,
    ownerCookie,
    memberCookie,
    ownerId,
  } = authFixture();

  // The Pi runtime is ESM-only; this suite runs through tsx's CommonJS loader.
  // Substitute the agent before loading the route, also preventing paid calls.
  replaceModule(t, "./lib/ai/agents/implementator/agent.ts", {
    exerciseAgent: {
      createSession() {
        throw new Error("Unexpected agent session in authorization test");
      },
      stream() {
        throw new Error("Unexpected agent call in authorization test");
      },
    },
  });
  const { NextRequest } = await import("next/server");
  const { POST } = await import("@/app/api/chat/route");
  function postRaw(body: string) {
    const request = new NextRequest("http://localhost:3000/api/chat", {
      body,
      headers: getHeaders(),
      method: "POST",
    });
    return POST(request);
  }
  const post = (body: unknown) => postRaw(JSON.stringify(body));
  const messages = [
    { id: "user", parts: [{ text: "Refine", type: "text" }], role: "user" },
  ];
  setRequestCookie();
  const anonymous = await postRaw("{");
  assert.equal(anonymous.status, 401);
  assert.match(await anonymous.text(), /auth\.SESSION_REQUIRED/u);

  setRequestCookie(ownerCookie);
  await Promise.all(
    [postRaw("{"), post({ messages, slug: 123 })].map(async (result) => {
      const response = await result;
      assert.equal(response.status, 400);
      z.strictObject({
        error: z.strictObject({
          code: z.literal("exercise.INVALID_GENERATION_REQUEST"),
          requestId: z.uuid(),
        }),
      }).parse(await response.json());
    })
  );
  assert.equal((await post({ messages, slug: "missing" })).status, 404);
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Private generation",
      slug: "private-generation",
    })
    .returning();
  setRequestCookie(memberCookie);
  const foreign = await post({ messages, slug: "private-generation" });
  assert.equal(foreign.status, 403);
  assert.match(await foreign.text(), /auth\.FORBIDDEN/u);
  setRequestCookie(ownerCookie);
  const noGeneration = await post({ messages, slug: "private-generation" });
  assert.equal(noGeneration.status, 400);
  assert.match(await noGeneration.text(), /exercise\.GENERATION_MISSING/u);

  const { getExerciseGenerations, saveGenerationPreview } =
    await import("@/lib/exercises/generations");
  const [generation] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      exerciseId: exercise.id,
      userId: ownerId,
      prompt: "Private prompt",
      status: "PENDING",
    })
    .returning();
  assert.ok(generation);
  const previewName = `auth-integration-exercise-preview-${generation.id}-12345678`;
  assert.equal(await saveGenerationPreview(generation.id, previewName), null);
  setRequestCookie(memberCookie);
  assert.deepEqual(await getExerciseGenerations(exercise.id), []);
  assert.equal(
    (await post({ messages, slug: "private-generation" })).status,
    403
  );
  setRequestCookie(ownerCookie);
  const [saved] = await getExerciseGenerations(exercise.id);
  assert.equal(saved.id, generation.id);
  assert.equal(saved.status, "PENDING");
});
