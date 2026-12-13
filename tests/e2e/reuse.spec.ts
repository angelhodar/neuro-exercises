import { expect } from "@playwright/test";
import { test } from "@/tests/support/fixtures";

const TEMPLATES_URL = /\/dashboard\/templates$/;
const CONFIG_PATH = "/exercises/color-sequence/config";
const TRIAL_COUNT_LABEL = "Número de ensayos";

test(
  "save and restore an exercise preset after reload",
  { tag: "@smoke" },
  async ({ page, professional }) => {
    await page.goto(CONFIG_PATH);
    await page.getByLabel(TRIAL_COUNT_LABEL, { exact: true }).fill("4");
    await page.getByRole("button", { name: "Guardar actual" }).click();
    const name = `Preset ${professional.id}`;
    await page.getByPlaceholder("Nombre del preset").fill(name);
    await page.getByRole("button", { exact: true, name: "Guardar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await page.getByPlaceholder("Buscar configuración...").fill(name);
    await page.getByRole("option", { exact: true, name }).click();
    await expect(
      page.getByLabel(TRIAL_COUNT_LABEL, { exact: true })
    ).toHaveValue("4");
  }
);

test(
  "a saved template appears in the list with its exercise after reload",
  { tag: "@smoke" },
  async ({ page, professional }) => {
    await page.goto(CONFIG_PATH);
    const exerciseName = await page
      .locator('[data-slot="card-title"]')
      .textContent();
    if (!exerciseName) {
      throw new Error("The reference exercise is missing a display name");
    }
    await page.goto("/dashboard/templates/create");
    const title = `Plantilla ${professional.id}`;
    await page
      .getByLabel("Título de la plantilla", { exact: true })
      .fill(title);
    await page
      .getByLabel("Descripción", { exact: true })
      .fill("Plantilla sintética de prueba");
    await page
      .getByRole("button", { exact: true, name: "Añadir ejercicio" })
      .click();
    const picker = page.getByRole("dialog");
    await picker.getByPlaceholder("Buscar ejercicio...").fill(exerciseName);
    await picker
      .locator('[data-slot="exercise-card"]')
      .filter({ has: page.getByText(exerciseName, { exact: true }) })
      .getByRole("button", { exact: true, name: "Añadir" })
      .click();
    const configure = page.getByRole("button", {
      exact: true,
      name: "Configurar",
    });
    const trials = page
      .getByRole("dialog")
      .getByLabel(TRIAL_COUNT_LABEL, { exact: true });
    await configure.click();
    await trials.fill("4");
    await page.keyboard.press("Escape");
    await expect(trials).toBeHidden();
    await configure.click();
    await expect(trials).toHaveValue("4");
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { exact: true, name: "Crear plantilla" })
      .click();
    await expect(page).toHaveURL(TEMPLATES_URL);
    await page.reload();
    await expect(
      page.getByRole("row").filter({ hasText: title })
    ).toContainText("1 ejercicios");
  }
);
