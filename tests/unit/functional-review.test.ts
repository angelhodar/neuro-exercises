import assert from "node:assert/strict";
import { test } from "node:test";
import { formatExerciseBrief } from "../../lib/ai/agents/common/exercise-brief";
import { functionalReviewReportSchema } from "../../lib/ai/agents/reviewer/report";
import { getReviewSpecification } from "../../lib/ai/agents/reviewer/specification";
import { wordCategoryBrief } from "../../scripts/demo-exercise/word-category/brief";

test("a selected checkpoint uses the original brief and completed revisions through that checkpoint", () => {
  const approvedBrief = formatExerciseBrief(wordCategoryBrief);
  const generations = [
    {
      codeBlobKey: "later",
      id: 5,
      prompt: "Later change",
      status: "COMPLETED",
    },
    { codeBlobKey: null, id: 1, prompt: approvedBrief, status: "ERROR" },
    { codeBlobKey: "first", id: 2, prompt: approvedBrief, status: "COMPLETED" },
    { codeBlobKey: null, id: 3, prompt: "Interrupted edit", status: "ERROR" },
    {
      codeBlobKey: "selected",
      id: 4,
      prompt: "Count only exact matches.",
      status: "COMPLETED",
    },
  ] as const;
  assert.equal(
    getReviewSpecification([...generations], 4),
    JSON.stringify({
      approvedBrief,
      approvedChanges: ["Count only exact matches."],
    })
  );
  assert.equal(getReviewSpecification([generations[0]], 5), null);
});

test("visual evidence is allowed on any check and must identify a capture rather than a path", () => {
  const artifactId = crypto.randomUUID();
  const check = {
    area: "results",
    expected: "Zapato → Ropa gana un punto.",
    observed: "El resultado muestra Incorrecta.",
    status: "fail",
    steps: ["Elige Ropa para Zapato y revisa la puntuación."],
    title: "Puntuación de categoría",
  };
  assert.ok(
    functionalReviewReportSchema.safeParse({
      checks: [
        { ...check, evidence: [{ artifactId, caption: "Fila del resultado" }] },
      ],
      summary: "Un error de puntuación.",
    }).success
  );
  assert.equal(
    functionalReviewReportSchema.safeParse({
      checks: [
        {
          ...check,
          evidence: [{ artifactId: "../../some-file.png", caption: "Captura" }],
        },
      ],
      summary: "Un error de puntuación.",
    }).success,
    false
  );
});
