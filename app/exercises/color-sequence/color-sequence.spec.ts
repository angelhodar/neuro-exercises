import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { publicTest as test } from "@/tests/support/fixtures";

const RESULTS_URL = /\/exercises\/color-sequence\/results\?/;
const CELL_NAME = /^Celda \d+$/;

test(
  "replay a two-flash Color Sequence and earn a point",
  { tag: "@smoke" },
  async ({ page }) => {
    const start = page.getByRole("button", { exact: true, name: "Empezar" });

    await test.step("Configure", async () => {
      await configureOneTrial(page);
      await expect(start).toBeVisible();
    });

    await test.step("Execute", async () => {
      await start.click();
      await replayTwoFlashes(page);
    });

    await test.step("Verify results", async () => {
      await expect(page).toHaveURL(RESULTS_URL);
      await expect(
        page.getByText("Resultados: Secuencia de Colores", { exact: true })
      ).toBeVisible();
      await expect(page.getByText("1/1", { exact: true })).toBeVisible();
    });
  }
);

async function configureOneTrial(page: Page) {
  await page.goto("/exercises/color-sequence/config");
  await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
  await page.getByLabel("Número de celdas", { exact: true }).fill("2");
  await page.getByLabel("Longitud de la secuencia", { exact: true }).fill("2");
  await page.getByLabel("Intervalo de iluminación (ms)").fill("1800");
  await page.getByRole("button", { exact: true, name: "Comenzar" }).click();
}

async function replayTwoFlashes(page: Page) {
  const cells = page.getByRole("button", { name: CELL_NAME });
  const highlighted = cells.and(page.locator('[data-highlighted="true"]'));
  await expect(cells).toHaveCount(2);
  await expect(highlighted).toBeDisabled();
  const first = await highlighted.getAttribute("aria-label");
  // Wait for a gap so the same cell can flash twice in a row.
  await expect(highlighted).toHaveCount(0);
  await expect(highlighted).toBeDisabled();
  const second = await highlighted.getAttribute("aria-label");

  if (!(first && second)) {
    throw new Error("Both highlighted cells must have accessible names");
  }
  await page.getByRole("button", { exact: true, name: first }).click();
  await page.getByRole("button", { exact: true, name: second }).click();
}
