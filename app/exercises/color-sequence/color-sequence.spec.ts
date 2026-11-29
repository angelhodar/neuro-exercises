import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { publicTest as test } from "../../../tests/support/fixtures";

const RESULTS_URL = /\/exercises\/color-sequence\/results\?/;

test("replay a two-flash Color Sequence and earn a point", async ({ page }) => {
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
});

async function configureOneTrial(page: Page) {
  await page.goto("/exercises/color-sequence/config");
  await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
  await page.getByLabel("Número de celdas", { exact: true }).fill("2");
  await page.getByLabel("Longitud de la secuencia", { exact: true }).fill("2");
  await page.getByLabel("Intervalo de iluminación (ms)").fill("1800");
  await page.getByRole("button", { exact: true, name: "Comenzar" }).click();
}

async function replayTwoFlashes(page: Page) {
  // The tiles are unlabeled visual stimuli. Wait for the outline to clear
  // between flashes so a repeated tile still counts as two flashes.
  const cells = page.locator("button.aspect-square");
  const highlighted = page.locator("button.aspect-square.outline-black");
  await expect(cells).toHaveCount(2);
  await expect(highlighted).toBeDisabled();
  const first = await highlighted.evaluate((cell) =>
    [...(cell.parentElement?.children ?? [])].indexOf(cell)
  );
  await expect(highlighted).toHaveCount(0);
  await expect(highlighted).toBeDisabled();
  const second = await highlighted.evaluate((cell) =>
    [...(cell.parentElement?.children ?? [])].indexOf(cell)
  );

  await cells.nth(first).click();
  await cells.nth(second).click();
}
