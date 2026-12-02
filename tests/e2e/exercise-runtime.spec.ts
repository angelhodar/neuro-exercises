import { expect } from "@playwright/test";
import { publicTest as test } from "@/tests/support/fixtures";

const EXERCISE_PATH = "/exercises/color-sequence";
const COUNTDOWN = /^[1-3]$/;

test("loads the shared configuration and starts the runtime countdown", async ({
  page,
}) => {
  await page.goto(`${EXERCISE_PATH}/config`);
  await expect(
    page.getByLabel("Número de ensayos", { exact: true })
  ).toBeVisible();
  await page.getByRole("button", { exact: true, name: "Comenzar" }).click();

  const start = page.getByRole("button", { exact: true, name: "Empezar" });
  await expect(start).toBeVisible();
  await start.click();
  const countdown = page.getByText(COUNTDOWN);
  await expect(countdown).toBeVisible();
  await expect(countdown).toBeHidden();
  await expect(start).toBeHidden();
});

test("missing and invalid runtime configuration return to configuration", async ({
  page,
}) => {
  for (const suffix of ["", "?config=invalid", "?config=%7B%7D"]) {
    // oxlint-disable-next-line no-await-in-loop -- Test each redirect sequentially in the same browser.
    await page.goto(`${EXERCISE_PATH}${suffix}`);
    // oxlint-disable-next-line no-await-in-loop -- Verify the redirect before navigating again.
    await expect(page).toHaveURL(`${EXERCISE_PATH}/config`);
  }
});
