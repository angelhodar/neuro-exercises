import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { publicTest as test } from "../../../tests/support/fixtures";

const RESULTS_URL = /\/exercises\/reaction-time-grid\/results\?/;

test("hit the first reaction-time target and let the second trial expire", async ({
  page,
}) => {
  const start = page.getByRole("button", { exact: true, name: "Empezar" });

  await test.step("Configure", async () => {
    await configureTwoTrials(page);
    await expect(start).toBeVisible();
  });

  await test.step("Execute", async () => {
    await start.click();
    await page
      .getByRole("button", { exact: true, name: "Celda objetivo" })
      .click();
    // Leave the second target unanswered so the exercise completes by timeout.
  });

  await test.step("Verify results", async () => {
    await expect(page).toHaveURL(RESULTS_URL);
    await expect(
      page.getByText("Resultados: Tiempo de Reacción", { exact: true })
    ).toBeVisible();
    await expect(page.getByText("1/2", { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Tabla", exact: true }).click();
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1).getByRole("cell", { name: "1/1" })).toBeVisible();
    await expect(rows.nth(2).getByRole("cell", { name: "0/1" })).toBeVisible();
  });
});

async function configureTwoTrials(page: Page) {
  await page.goto("/exercises/reaction-time-grid/config");
  await page.getByLabel("Número de ensayos", { exact: true }).fill("2");
  await page.getByLabel("Tamaño de la cuadrícula", { exact: true }).fill("3");
  await page.getByLabel("Retraso mínimo (ms)").fill("200");
  await page.getByLabel("Retraso máximo (ms)").fill("201");
  await page.getByRole("button", { exact: true, name: "Comenzar" }).click();
}
