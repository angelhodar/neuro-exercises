import { expect } from "@playwright/test";
import { setupExerciseMedia } from "@/tests/support/exercise-media";
import { publicTest as test } from "@/tests/support/fixtures";

const CATEGORY = /^e2e-(?:animal|comida)$/;
const ANIMAL = /^(?:Gato|Perro) sintético$/;

test("choose the image matching the displayed category", async ({ page }) => {
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  await test.step("Configure", async () => {
    await setupExerciseMedia(page);
    await page.goto("/exercises/visual-recognition/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
    await page.getByLabel("Imágenes por pregunta").fill("2");
    await page.getByLabel("Imágenes correctas").fill("1");
    const tags = page.locator('[data-slot="combobox-chips"]');
    const remove = tags.locator('[data-slot="combobox-chip-remove"]');
    await remove.first().click();
    await remove.first().click();
    const search = tags.getByRole("combobox");
    await search.fill("e2e-animal");
    await page.getByRole("option", { name: "e2e-animal" }).click();
    await search.fill("e2e-comida");
    await page.getByRole("option", { name: "e2e-comida" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await expect(start).toBeVisible();
  });
  await test.step("Execute", async () => {
    await start.click();
    const category = await page.getByText(CATEGORY).textContent();
    const animal = page.getByText(ANIMAL);
    const food = page.getByText("Pan sintético");
    await expect(animal).toBeVisible();
    await expect(food).toBeVisible();
    await (category === "e2e-animal" ? animal : food).click();
  });
  await test.step("Verify results", async () => {
    await expect(
      page.getByText("Resultados: Reconocimiento Visual")
    ).toBeVisible();
    await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  });
});
