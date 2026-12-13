import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { test } from "@/tests/support/fixtures";

const SAVE_BUTTON = /Guardar/;
const NEW_TEST_BUTTON = /Nuevo test/i;
const PATIENT_URL = /\/dashboard\/patients\/\d+$/;

test(
  "patient, session, and assessment persist and remain private to their creator",
  { tag: "@smoke" },
  async ({ page, professional, openAsStranger }) => {
    const name = `Paciente ${professional.id}`;
    const dialog = page.getByRole("dialog");
    await test.step("Create and open the patient", async () => {
      await createPatient(page, name);
      await page
        .getByRole("row")
        .filter({ hasText: name })
        .getByRole("button", {
          exact: true,
          name: `Ver paciente ${name} Sintético`,
        })
        .click();
      await expect(page).toHaveURL(PATIENT_URL);
    });
    await test.step("Record and revise a session", async () => {
      await page
        .getByRole("button", { exact: true, name: "Nueva sesión" })
        .first()
        .click();
      await dialog.getByLabel("Tipo de sesión *", { exact: true }).click();
      await page
        .getByRole("option", { exact: true, name: "Tratamiento" })
        .click();
      await dialog.getByLabel("Disciplina *", { exact: true }).click();
      await page
        .getByRole("option", { exact: true, name: "Neuropsicología" })
        .click();
      await dialog
        .getByLabel("Observaciones", { exact: true })
        .fill("Observación sintética inicial");
      await dialog
        .getByRole("button", { exact: true, name: "Crear sesión" })
        .click();
      await expect(dialog).toHaveCount(0);
      await page
        .getByRole("row")
        .filter({ hasText: "Observación sintética inicial" })
        .getByRole("button", { exact: true, name: "Editar sesión" })
        .click();
      await dialog
        .getByLabel("Observaciones", { exact: true })
        .fill("Observación sintética revisada");
      await dialog.getByRole("button", { name: SAVE_BUTTON }).click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: "Observación sintética revisada" })
      ).toContainText("Neuropsicología");
    });
    await test.step("Verify an assessment survives reload", async () => {
      await page.getByRole("tab", { exact: true, name: "Tests" }).click();
      await page.getByRole("button", { name: NEW_TEST_BUTTON }).first().click();
      await dialog.getByLabel("Proceso evaluado *", { exact: true }).click();
      await page.getByRole("option", { exact: true, name: "Atención" }).click();
      await dialog
        .getByLabel("Nombre del test", { exact: true })
        .fill("Evaluación sintética");
      await dialog.getByLabel("Puntuación", { exact: true }).fill("7/10");
      await dialog
        .getByRole("button", { exact: true, name: "Crear test" })
        .click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await page.getByRole("tab", { exact: true, name: "Tests" }).click();
      await expect(
        page.getByRole("row").filter({ hasText: "Evaluación sintética" })
      ).toContainText("7/10");
    });
    await test.step("Deny another professional direct and list access", async () => {
      const strangerPage = await openAsStranger(page.url());
      // A streamed Next.js notFound response can have HTTP status 200.
      await expect(
        strangerPage.getByRole("heading", { exact: true, name: "404" })
      ).toBeVisible();
      await expect(strangerPage.getByText(name)).toHaveCount(0);
      await strangerPage.goto("/dashboard/patients");
      await expect(
        strangerPage.getByRole("heading", { name: "Pacientes", exact: true })
      ).toBeVisible();
      await expect(
        strangerPage.getByRole("row").filter({ hasText: name })
      ).toHaveCount(0);
    });
  }
);

test("rename and delete a patient", async ({ page }) => {
  await createPatient(page, "Original");
  const dialog = page.getByRole("dialog");
  await page
    .getByRole("row")
    .filter({ hasText: "Original" })
    .getByRole("button", { name: "Editar paciente" })
    .click();
  await dialog.getByLabel("Nombre *", { exact: true }).fill("Actualizado");
  await dialog.getByRole("button", { name: SAVE_BUTTON }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page
    .getByRole("row")
    .filter({ hasText: "Actualizado" })
    .getByRole("button", { name: "Eliminar paciente" })
    .click();
  await dialog.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("No hay pacientes registrados")).toBeVisible();
});

async function createPatient(page: Page, name: string) {
  await page.goto("/dashboard/patients");
  const create = { exact: true, name: "Crear paciente" };
  await page.getByRole("button", create).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre *", { exact: true }).fill(name);
  await dialog.getByLabel("Apellidos *", { exact: true }).fill("Sintético");
  await dialog.getByRole("button", create).click();
  await expect(dialog).toBeHidden();
}
