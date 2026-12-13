import { expect } from "@playwright/test";
import { spanishWordsDataset } from "@/app/exercises/syllables/spanish-words-dataset";
import { publicTest as test } from "@/tests/support/fixtures";

const SYLLABLE = /^[a-záéíóúñ]+$/u;

function syllableKey(parts: readonly string[]) {
  return parts.toSorted((a, b) => a.localeCompare(b, "es")).join("-");
}

test("rebuild the Spanish word from its three shuffled syllables", async ({
  page,
}) => {
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  await test.step("Configure", async () => {
    await page.goto("/exercises/syllables/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("1");
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await expect(start).toBeVisible();
  });
  await test.step("Execute", async () => {
    await start.click();
    const tiles = page.getByRole("button", { name: SYLLABLE });
    await expect(tiles).toHaveCount(3);
    const letters = syllableKey(await tiles.allTextContents());
    const word = spanishWordsDataset[3].find(
      ({ syllables }) => syllableKey(syllables) === letters
    );
    if (!word) {
      throw new Error(`Unknown syllables: ${letters}`);
    }
    for (const syllable of word.syllables) {
      // oxlint-disable-next-line no-await-in-loop -- The word is built in spoken order.
      await page
        .getByRole("button", { name: syllable, exact: true })
        .last()
        .click();
    }
  });
  await test.step("Verify results", async () => {
    await expect(page.getByText("Resultados: Sílabas")).toBeVisible();
    await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  });
});
