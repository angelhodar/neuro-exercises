import assert from "node:assert/strict";
import { test } from "node:test";

import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("presets can be read and deleted only by their creator", async () => {
  const { setRequestCookie, database, ownerCookie, memberCookie } =
    authFixture();

  const { createExercisePreset, deleteExercisePreset, getExercisePresets } =
    await import("@/app/actions/presets");
  const [exercise] = await database
    .insert(schema.exercises)
    .values({ displayName: "Preset privacy", slug: "preset-privacy" })
    .returning();
  setRequestCookie(ownerCookie);
  const presetCreation = await createExercisePreset({
    config: {
      automaticNextQuestion: true,
      endConditionType: "questions",
      timeLimitSeconds: 0,
      totalQuestions: 2,
    },
    exerciseId: exercise.id,
    name: "Owner preset",
  });
  assert.ok(presetCreation.ok);
  const preset = presetCreation.data;
  setRequestCookie(memberCookie);
  assert.deepEqual(await getExercisePresets(exercise.id), []);
  await deleteExercisePreset(preset.id);
  setRequestCookie(ownerCookie);
  assert.deepEqual(
    (await getExercisePresets(exercise.id)).map(({ id }) => id),
    [preset.id]
  );
  await deleteExercisePreset(preset.id);
  assert.deepEqual(await getExercisePresets(exercise.id), []);
});
