import { expect } from "@playwright/test";
import { exerciseDisplayName } from "../fixtures/exercises";
import { withTestDatabase } from "../support/database";
import { test } from "../support/fixtures";

const TEMPLATES_URL = /\/dashboard\/templates$/;

test("save and restore an exercise preset after reload", async ({
  page,
  professional,
}) => {
  await page.goto("/exercises/stroop-color-interference/config");
  await page.getByLabel("Número de opciones", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Guardar actual" }).click();
  const name = `Preset ${professional.id}`;
  await page.getByPlaceholder("Nombre del preset").fill(name);
  await page.getByRole("button", { exact: true, name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await page.getByPlaceholder("Buscar configuración...").fill(name);
  await page.getByRole("option", { exact: true, name }).click();
  await expect(
    page.getByLabel("Número de opciones", { exact: true })
  ).toHaveValue("4");
});

test("a saved template appears in the list and retains its items locally", async ({
  page,
  professional,
  testRun,
}) => {
  await page.goto("/dashboard/templates/create");
  const title = `Plantilla ${professional.id}`;
  await page.getByLabel("Título de la plantilla", { exact: true }).fill(title);
  await page
    .getByLabel("Descripción", { exact: true })
    .fill("Plantilla sintética de prueba");
  for (const slug of ["stroop-color-interference", "color-sequence"]) {
    // oxlint-disable-next-line no-await-in-loop -- Add each exercise in order through the UI.
    await page
      .getByRole("button", { exact: true, name: "Añadir ejercicio" })
      .click();
    // oxlint-disable-next-line no-await-in-loop -- Fill the search after opening the picker.
    await page
      .getByRole("dialog")
      .getByPlaceholder("Buscar ejercicio...")
      .fill(exerciseDisplayName(testRun.exercises, slug));
    // oxlint-disable-next-line no-await-in-loop -- Finish selecting before opening the next picker.
    await page
      .getByRole("dialog")
      .getByRole("button", { exact: true, name: "Añadir" })
      .click();
  }
  await page
    .getByRole("button", { exact: true, name: "Configurar" })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Número de opciones", { exact: true })
    .fill("4");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { exact: true, name: "Crear plantilla" })
    .click();
  await expect(page).toHaveURL(TEMPLATES_URL);
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: title })).toContainText(
    "2 ejercicios"
  );

  if (!process.env.E2E_BASE_URL) {
    const { rows } = await withTestDatabase((pool) =>
      pool.query<{ position: number; slug: string; options: string | null }>(
        `SELECT i.position, e.slug, i.config->>'numOptions' AS options
         FROM exercise_template_items i
         JOIN exercise_templates t ON t.id = i.template_id
         JOIN exercises e ON e.id = i.exercise_id
         WHERE t.creator_id = $1 AND t.title = $2
         ORDER BY i.position`,
        [professional.id, title]
      )
    );
    expect(rows).toEqual([
      { options: "4", position: 0, slug: "stroop-color-interference" },
      { options: null, position: 1, slug: "color-sequence" },
    ]);
  }
});
