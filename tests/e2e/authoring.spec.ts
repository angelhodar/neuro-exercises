import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { z } from "zod";
import { test } from "@/tests/support/fixtures";
import { brief, proposal, question } from "@/tests/support/refinement";

const idea = "Reconocer imágenes de animales";
const refinement = "**/api/exercise-refinement*";
const draftUrl = /\/dashboard\/exercises\/create\?draft=[\da-f-]+$/;
const turnSchema = z.object({
  draftId: z.uuid(),
  revision: z.number(),
  messages: z.array(
    z.object({ parts: z.array(z.object({ output: z.unknown().optional() })) })
  ),
});

test("an interrupted idea can be reopened only by its author", async ({
  page,
  openAsStranger,
}) => {
  await startDraft(page);
  const draft = page.url();

  const strangerPage = await openAsStranger(draft);
  await expect(
    strangerPage.getByRole("heading", { name: "404", exact: true })
  ).toBeVisible();
  await expect(strangerPage.getByText(idea)).toHaveCount(0);

  await page.getByRole("link", { name: "Mis borradores" }).click();
  await page.getByRole("link", { name: idea }).click();
  await expect(page).toHaveURL(draft);
  await expect(page.getByText(idea)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continuar borrador" })
  ).toBeEnabled();
});

test("retry refinement, answer a question and revise the proposed brief", async ({
  page,
}) => {
  const requests: z.infer<typeof turnSchema>[] = [];
  const feedback = "Reducir a cinco intentos";
  await startDraft(page);
  // Reload the persisted idea before exercising retry. The initial creation
  // can remount the conversation and replace a transient error with Resume.
  await page.reload();
  await page.route(refinement, (route) => {
    requests.push(turnSchema.parse(route.request().postDataJSON()));
    switch (requests.length) {
      case 1: {
        return route.fulfill({ status: 503, json: {} });
      }
      case 2: {
        return respond(route, 1, question);
      }
      case 3: {
        return respond(route, 2, proposal);
      }
      case 4: {
        return respond(route, 3, {
          ...proposal,
          toolCallId: "brief-2",
          input: { brief: { ...brief, completionCriteria: "Cinco intentos" } },
        });
      }
      default: {
        return route.abort();
      }
    }
  });
  await page.getByRole("button", { name: "Continuar borrador" }).click();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText(question.input.question)).toBeVisible();
  const create = page.getByRole("button", {
    name: "Crear ejercicio",
    exact: true,
  });
  await expect(create).toBeHidden();
  await page.getByLabel("Añadir una respuesta personalizada").fill("Diez");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(
    page.getByText(brief.completionCriteria, { exact: true })
  ).toBeVisible();
  await expect(create).toBeEnabled();
  const changes = page.getByLabel("Cambios en los requisitos");
  await changes.fill(feedback);
  await changes.press("Enter");
  await expect(page.getByText("Cinco intentos", { exact: true })).toBeVisible();
  await expect(
    page.getByText(brief.completionCriteria, { exact: true })
  ).toBeHidden();
  await expect(create).toBeEnabled();
  const draftId = new URL(page.url()).searchParams.get("draft");
  expect(requests).toMatchObject(
    [0, 0, 1, 2].map((revision) => ({ draftId, revision }))
  );
  const lastOutput = (turn: z.infer<typeof turnSchema>) =>
    turn.messages.at(-1)?.parts.at(-1)?.output;
  expect(lastOutput(requests[2])).toMatchObject({ freeText: "Diez" });
  expect(lastOutput(requests[3])).toEqual({ accepted: false, feedback });
});

async function startDraft(page: Page) {
  await page.route(refinement, (route) =>
    route.fulfill({ status: 503, json: {} })
  );
  await page.goto("/dashboard/exercises/create");
  await page.getByRole("textbox").fill(idea);
  await page.getByRole("button", { name: "Afinar idea" }).click();
  await expect(page).toHaveURL(draftUrl);
  await expect(page.getByText(idea, { exact: true })).toBeVisible();
}

// Only the initial draft is persisted here. Approval is tested with a real
// saved proposal and fake asset generators in the integration suite.
function respond(
  route: Route,
  revision: number,
  part: typeof question | typeof proposal
) {
  const chunks = [
    { type: "start", messageId: `response-${revision}` },
    { type: "start-step" },
    {
      type: "tool-input-available",
      toolName: part.type.slice("tool-".length),
      toolCallId: part.toolCallId,
      input: part.input,
    },
    { type: "finish-step" },
    { type: "finish" },
  ];
  return route.fulfill({
    contentType: "text/event-stream",
    headers: {
      "x-vercel-ai-ui-message-stream": "v1",
      "x-draft-revision": String(revision),
    },
    body: `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
  });
}
