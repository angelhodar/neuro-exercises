import { expect } from "@playwright/test";
import { smokeExerciseSlugs } from "../../lib/e2e/fixtures";
import { exerciseDisplayName, publicTest as test } from "../support/fixtures";

const CONFIG_URL = /\/stroop-color-interference\/config$/;

for (const slug of smokeExerciseSlugs) {
  test(`loads browser-safe configuration for ${slug}`, async ({
    page,
    testRun,
  }) => {
    await page.goto(`/exercises/${slug}/config`);
    await expect(
      page.getByText(exerciseDisplayName(testRun.exercises, slug), {
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { exact: true, name: "Comenzar" })
    ).toBeVisible();
    await expect(
      page.getByText("Error loading exercise configuration")
    ).toHaveCount(0);
  });
}

test("missing and invalid runtime configuration return to configuration", async ({
  page,
}) => {
  for (const suffix of ["", "?config=invalid", "?config=%7B%7D"]) {
    // oxlint-disable-next-line no-await-in-loop -- Test each redirect sequentially in the same browser.
    await page.goto(`/exercises/stroop-color-interference${suffix}`);
    // oxlint-disable-next-line no-await-in-loop -- Verify the redirect before navigating again.
    await expect(page).toHaveURL(CONFIG_URL);
  }
});
