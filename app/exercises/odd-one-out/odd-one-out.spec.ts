import { expect } from "@playwright/test";
import { setupExerciseMedia } from "@/tests/support/exercise-media";
import { publicTest as test } from "@/tests/support/fixtures";

test("pick the food among two animals", async ({ page }) => {
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  await test.step("Configure", async () => {
    await setupExerciseMedia(page);
    await page.goto("/exercises/odd-one-out/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
    await page.getByRole("button", { name: "Pregunta 1", exact: true }).click();
    const pickers = page.getByRole("button", { name: "Añadir archivo" });
    const dialog = page.getByRole("dialog");
    await pickers.first().click();
    await dialog.getByRole("textbox").fill("sintético");
    await dialog.getByText("Gato sintético").click();
    await dialog.getByText("Perro sintético").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await pickers.last().click();
    await dialog.getByRole("textbox").fill("sintético");
    await dialog.getByText("Pan sintético").click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await expect(start).toBeVisible();
  });
  await test.step("Execute", async () => {
    await start.click();
    await expect(page.getByText("Gato sintético")).toBeVisible();
    await expect(page.getByText("Perro sintético")).toBeVisible();
    await page.getByText("Pan sintético").click();
  });
  await test.step("Verify results", async () => {
    await expect(page.getByText("Resultados: Odd-One-Out")).toBeVisible();
    await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
    await expect(page.getByText("Correcto", { exact: true })).toBeVisible();
  });
});
