import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { publicTest as test } from "../../../tests/support/fixtures";

const CONFIG_URL = /\/exercises\/stroop-color-interference\/config$/;
const RESULTS_URL = /\/exercises\/stroop-color-interference\/results\?/;
const COLOR_WORD = /^(?:Rojo|Azul|Verde|Amarillo|Naranja|Morado|Rosa|Negro)$/;
const INK_COLOR_NAMES: Record<string, string> = {
  "rgb(24, 24, 27)": "Negro",
  "rgb(34, 197, 94)": "Verde",
  "rgb(59, 130, 246)": "Azul",
  "rgb(139, 92, 246)": "Morado",
  "rgb(234, 179, 8)": "Amarillo",
  "rgb(236, 72, 153)": "Rosa",
  "rgb(239, 68, 68)": "Rojo",
  "rgb(249, 115, 22)": "Naranja",
};

test("answer Stroop with the ink color instead of the printed word", async ({
  page,
}) => {
  const start = page.getByRole("button", { exact: true, name: "Empezar" });

  await test.step("Configure", async () => {
    await page.goto("/exercises/stroop-color-interference/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
    await page.getByLabel("Número de opciones", { exact: true }).fill("2");
    await page.getByRole("button", { exact: true, name: "Comenzar" }).click();
    await expect(start).toBeVisible();
  });

  await test.step("Execute", async () => {
    await start.click();
    await selectInkColor(page);
  });

  await test.step("Verify results", async () => {
    await expect(page).toHaveURL(RESULTS_URL);
    await expect(
      page.getByText("Resultados: Stroop", { exact: true })
    ).toBeVisible();
    await expect(page.getByText("100.0%", { exact: true })).toBeVisible();
    await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  });
});

test("reject a Stroop configuration with only one answer option", async ({
  page,
}) => {
  await page.goto("/exercises/stroop-color-interference/config");
  await page.getByLabel("Número de opciones", { exact: true }).fill("1");
  await page.getByRole("button", { exact: true, name: "Comenzar" }).click();
  await expect(page.getByText("Debe haber al menos 2 opciones")).toBeVisible();
  await expect(page).toHaveURL(CONFIG_URL);
});

async function selectInkColor(page: Page) {
  const stimulus = page
    .getByRole("heading", { level: 1 })
    .filter({ hasText: COLOR_WORD });
  await expect(stimulus).toBeVisible();
  const ink = await stimulus.evaluate(
    (element) => getComputedStyle(element).color
  );
  const answer = INK_COLOR_NAMES[ink];
  expect(answer, `Name for rendered ink color ${ink}`).toBeDefined();
  await expect(stimulus).not.toHaveText(answer);
  await page.getByRole("button", { exact: true, name: answer }).click();
}
