import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { STROOP_COLORS } from "@/app/exercises/stroop-color-interference/stroop-color-interference.schema";
import { publicTest as test } from "@/tests/support/fixtures";

const CONFIG_URL = /\/exercises\/stroop-color-interference\/config$/;
const RESULTS_URL = /\/exercises\/stroop-color-interference\/results\?/;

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
  const stimulus = page.getByTestId("stroop-stimulus");
  await expect(stimulus).toBeVisible();
  const ink = await stimulus.evaluate(
    (element) => getComputedStyle(element).color
  );
  const color = STROOP_COLORS.find(({ value }) => {
    const red = Number.parseInt(value.slice(1, 3), 16);
    const green = Number.parseInt(value.slice(3, 5), 16);
    const blue = Number.parseInt(value.slice(5, 7), 16);
    return ink === `rgb(${red}, ${green}, ${blue})`;
  });
  if (!color) {
    throw new Error(`Unknown rendered Stroop ink color: ${ink}`);
  }
  const answer = color.name;
  await expect(stimulus).not.toHaveText(answer);
  await page.getByRole("button", { exact: true, name: answer }).click();
}
