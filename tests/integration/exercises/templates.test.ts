import assert from "node:assert/strict";
import { test } from "node:test";
import { exercises } from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("templates retain the exercise order and each exercise's own configuration", async () => {
  const { database, ownerCookie, ownerId, setRequestCookie } = authFixture();
  const { createExerciseTemplate, getExerciseTemplates } =
    await import("@/app/actions/templates");
  const [first, second] = await database
    .insert(exercises)
    .values([
      { displayName: "First", slug: "first" },
      { displayName: "Second", slug: "second" },
    ])
    .returning();
  const config = {
    automaticNextQuestion: true,
    endConditionType: "questions" as const,
    timeLimitSeconds: 0,
    totalQuestions: 4,
  };
  const items = [
    { exerciseId: first.id, config, position: 1 },
    {
      exerciseId: second.id,
      config: { ...config, totalQuestions: 2 },
      position: 0,
    },
  ];
  setRequestCookie(ownerCookie);
  const saved = await createExerciseTemplate({ title: "Two exercises", items });
  assert.ok(saved.ok);
  const template = (await getExerciseTemplates()).find(
    (row) => row.id === saved.data.id
  );
  assert.equal(template?.creatorId, ownerId);
  assert.deepEqual(
    template?.exerciseTemplateItems.map(
      ({ exerciseId, config: settings, position }) => ({
        exerciseId,
        config: settings,
        position,
      })
    ),
    items.toReversed()
  );
});
