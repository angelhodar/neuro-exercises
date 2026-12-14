import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { brief, question } from "@/lib/e2e/refinement";
import { test } from "@/tests/support/fixtures";

const idea = "Reconocer imágenes de animales";
const list = "/dashboard/exercises/create";
const draftUrl = /\/dashboard\/exercises\/create\/[\da-f-]+$/;

test("only the author can reopen, rename and delete an interrupted idea", async ({
  page,
  openAsStranger,
}) => {
  await startDraft(page);
  const draft = page.url();
  const stranger = await openAsStranger(draft);
  await expect(
    stranger.getByRole("heading", { name: "404", exact: true })
  ).toBeVisible();
  await expect(stranger.getByText(idea)).toHaveCount(0);

  await page.getByRole("link", { name: "Mis borradores" }).click();
  await expect(page.getByRole("link", { name: idea })).toContainText(
    "Revisión pendiente"
  );
  await page
    .getByRole("button", { name: `Renombrar borrador: ${idea}` })
    .click();
  const title = "Atención con animales";
  await page.getByLabel("Título del borrador").fill(title);
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await page.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(draft);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText(idea, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
  await page.getByRole("link", { name: "Mis borradores" }).click();
  await page
    .getByRole("button", { name: `Eliminar borrador: ${title}` })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar", exact: true })
    .click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
  await page.goto(draft);
  await expect(
    page.getByRole("heading", { name: "404", exact: true })
  ).toBeVisible();
});

test("retry refinement and resume a saved question, answer and revised proposal", async ({
  page,
}) => {
  await startDraft(page);
  await page.reload();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText(question.input.question)).toBeVisible();
  await page.reload();
  await page.getByText("Razonamiento", { exact: true }).click();
  await expect(page.getByText("Falta concretar la duración.")).toBeVisible();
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
  const feedback = "Reducir a cinco intentos";
  const changes = page.getByLabel("Cambios en los requisitos");
  await changes.fill(feedback);
  // Hold the real submission so even a fast preview exercises the pending state.
  const release = Promise.withResolvers<undefined>();
  await page.route(
    page.url(),
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 }
  );
  const progress = page.getByText("Revisando los cambios solicitados…");
  try {
    await changes.press("Enter");
    await expect(progress).toBeVisible();
    await expect(changes).toBeDisabled();
    await expect(create).toBeDisabled();
  } finally {
    release.resolve(undefined);
  }
  await expect(page.getByText(feedback, { exact: true })).toBeVisible();
  await expect(progress).toBeHidden();
  await expect(create).toBeDisabled();
  await page.reload();
  await expect(create).toBeDisabled();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Cinco intentos", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(feedback, { exact: true })).toBeVisible();
  await expect(page.getByText("Diez", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Cinco intentos", { exact: true })).toBeVisible();
  await expect(
    page.getByText(brief.completionCriteria, { exact: true })
  ).toBeHidden();
  await expect(create).toBeEnabled();
  await page.getByRole("link", { name: "Mis borradores" }).click();
  await expect(page.getByRole("link", { name: idea })).toContainText(
    "Listo para aprobar"
  );
});

const draftTest = test.extend({ withDraft: true });
draftTest(
  "a stale tab automatically restores the winning answer and next question",
  async ({ page }) => {
    await page.goto(list);
    await page.getByRole("link", { name: /Practicar atención visual/ }).click();
    await expect(page).toHaveURL(draftUrl);
    const other = await page.context().newPage();
    await other.goto(page.url());
    await expect(other.getByText("¿Cuántos intentos?")).toBeVisible();
    await answer(page, "Diez");
    await expect(page.getByText("¿Con límite de tiempo?")).toBeVisible();
    await answer(other, "Cinco");
    await expect(
      other.getByText(/El borrador cambió en otra pestaña/)
    ).toBeVisible();
    await expect(other.getByText("¿Con límite de tiempo?")).toBeVisible();
    await expect(other.getByText("Diez", { exact: true })).toBeVisible();
    await expect(other.getByText("Cinco", { exact: true })).toHaveCount(0);
    await expect(
      other.getByLabel("Añadir una respuesta personalizada")
    ).toHaveValue("");
  }
);

async function answer(page: Page, value: string) {
  await page.getByLabel("Añadir una respuesta personalizada").fill(value);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
}

async function startDraft(page: Page) {
  await page.goto(list);
  await page.getByLabel("Idea del ejercicio").fill(idea);
  await page.getByRole("button", { name: "Afinar idea" }).click();
  await expect(page).toHaveURL(draftUrl);
  await expect(
    page.getByRole("region", { name: "Historial de requisitos" })
  ).toContainText(idea);
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
}
