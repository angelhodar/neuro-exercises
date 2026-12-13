import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { refinementRequestSchema } from "@/lib/schemas/exercise-refinement";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";
import { test } from "@/tests/support/fixtures";
import { brief, proposal, question } from "@/tests/support/refinement";

const idea = "Reconocer imágenes de animales";
const refinement = "**/api/exercise-refinement*";
const draftUrl = /\/dashboard\/exercises\/create\/[\da-f-]+$/;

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
  await page.getByRole("link", { name: "Mis borradores" }).click();
  await page
    .getByRole("button", { name: `Eliminar borrador: ${idea}` })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("link", { name: idea })).toHaveCount(0);
  await page.goto(draft);
  await expect(
    page.getByRole("heading", { name: "404", exact: true })
  ).toBeVisible();
});

test("retry refinement, answer a question and revise the proposed brief", async ({
  page,
}) => {
  const requests: {
    draftId: string;
    revision: number;
    action: RefinementAction;
  }[] = [];
  const feedback = "Reducir a cinco intentos";
  await startDraft(page);
  await page.reload();
  await page.route(refinement, (route) => {
    requests.push(
      refinementRequestSchema.parse(route.request().postDataJSON())
    );
    switch (requests.length) {
      case 1: {
        return respond(route, 1);
      }
      case 2: {
        return respond(route, 2, question);
      }
      case 3: {
        return respond(route, 4, proposal);
      }
      case 4: {
        return respond(route, 6, {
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
  await answer(page, "Diez");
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
  const draftId = new URL(page.url()).pathname.split("/").at(-1);
  expect(requests).toMatchObject(
    [0, 1, 3, 5].map((revision) => ({ draftId, revision }))
  );
  expect(requests[2].action).toMatchObject({
    type: "answer",
    answer: { freeText: "Diez" },
  });
  expect(requests[3].action).toEqual({ type: "revise", feedback });
});

const draftTest = test.extend({ withDraft: true });
draftTest(
  "a stale tab reloads the saved draft instead of retrying a conflicting turn",
  async ({ page }) => {
    await page.goto("/dashboard/exercises/create");
    await page.getByRole("link", { name: /Practicar atención visual/ }).click();
    await expect(page).toHaveURL(draftUrl);
    const other = await page.context().newPage();
    await other.goto(page.url());
    await expect(other.getByText("¿Cuántos intentos?")).toBeVisible();
    await answer(page, "Diez");
    await expect(page.getByText("¿Con límite de tiempo?")).toBeVisible();
    await answer(other, "Cinco");
    await expect(
      other.getByRole("button", { name: "Recargar borrador" })
    ).toBeVisible();
    await expect(other.getByRole("button", { name: "Reintentar" })).toHaveCount(
      0
    );
    await other.getByRole("button", { name: "Recargar borrador" }).click();
    await expect(other.getByText("¿Con límite de tiempo?")).toBeVisible();
    await expect(other.getByText("Diez", { exact: true })).toBeVisible();
    await expect(other.getByText("Cinco", { exact: true })).toHaveCount(0);
  }
);

async function answer(tab: Page, value: string) {
  await tab.getByLabel("Añadir una respuesta personalizada").fill(value);
  await tab.getByRole("button", { name: "Continuar", exact: true }).click();
}

async function startDraft(page: Page) {
  await page.route(refinement, (route) =>
    route.fulfill({ status: 503, json: {} })
  );
  await page.goto("/dashboard/exercises/create");
  await page.getByRole("textbox").fill(idea);
  await page.getByRole("button", { name: "Afinar idea" }).click();
  await expect(page).toHaveURL(draftUrl);
  await expect(page.getByText(idea, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
}

// Only the initial draft is persisted here. Approval is tested with a real
// saved proposal and fake asset generators in the integration suite.
function respond(
  route: Route,
  revision: number,
  part?: typeof question | typeof proposal
) {
  const chunks = [
    { type: "start", messageId: "assistant-1" },
    { type: "start-step" },
    ...(part
      ? [
          {
            type: "tool-input-available",
            toolName: part.type.slice("tool-".length),
            toolCallId: part.toolCallId,
            input: part.input,
          },
        ]
      : [
          { type: "text-start", id: "text" },
          { type: "text-delta", id: "text", delta: "No tool" },
          { type: "text-end", id: "text" },
        ]),
    { type: "finish-step" },
    { type: "finish" },
    part
      ? { type: "data-draft-revision", data: revision + 1, transient: true }
      : { type: "error", errorText: "exercise.REFINEMENT_FAILED" },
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
