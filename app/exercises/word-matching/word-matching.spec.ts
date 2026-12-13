import { expect } from "@playwright/test";
import { wordGroups } from "@/app/exercises/word-matching/word-groups-dataset";
import { publicTest as test } from "@/tests/support/fixtures";

test("correct a mismatch and complete all three object-category pairs", async ({
  page,
}) => {
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  await test.step("Configure", async () => {
    await page.goto("/exercises/word-matching/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await expect(start).toBeVisible();
  });
  await test.step("Execute", async () => {
    await start.click();
    await expect(page.getByText("0 / 3 grupos emparejados")).toBeVisible();
    const words = new Set(await page.getByRole("button").allTextContents());
    const pairs = wordGroups.filter(({ object }) => words.has(object));
    expect(pairs).toHaveLength(3);
    const choose = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await choose(pairs[0].object);
    await choose(pairs[1].category);
    await expect(page.getByText("Incorrecto, intenta de nuevo")).toBeVisible();
    for (const { object, category } of pairs) {
      // oxlint-disable-next-line no-await-in-loop -- Each selection activates the next column.
      await choose(object);
      // oxlint-disable-next-line no-await-in-loop -- Complete the pair before starting another.
      await choose(category);
    }
  });
  await test.step("Verify results", async () => {
    await expect(
      page.getByText("Resultados: Asociación de Palabras")
    ).toBeVisible();
    await page.getByRole("tab", { name: "Tabla" }).click();
    const cells = page
      .getByRole("row")
      .filter({ hasText: "Con errores" })
      .getByRole("cell");
    await expect(cells.nth(2)).toHaveText("3");
    await expect(cells.nth(3)).toHaveText("1");
  });
});
