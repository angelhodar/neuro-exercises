import { expect } from "@playwright/test";
import { test } from "@/tests/support/fixtures";
import { deploymentHeaders } from "@/tests/support/preview-environment";
import { signInUser } from "@/tests/support/sign-in";

const ORGANIZATIONS_PATH = "/dashboard/organizations";

test("a created organization persists and is hidden from a non-member", async ({
  baseURL,
  browser,
  page,
  testRun,
}) => {
  const name = `Organización sintética ${testRun.runId}`;
  await page.goto(ORGANIZATIONS_PATH);
  await page
    .getByRole("button", { exact: true, name: "Crear organización" })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Nombre de la organización *", { exact: true })
    .fill(name);
  await dialog.getByRole("button", { exact: true, name: "Crear" }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  const organization = page.getByRole("row").filter({ hasText: name });
  await expect(organization).toBeVisible();
  await organization.locator(`a[href^="${ORGANIZATIONS_PATH}/"]`).click();
  await expect(page.getByRole("heading", { exact: true, name })).toBeVisible();

  const strangerContext = await browser.newContext({
    baseURL,
    extraHTTPHeaders: deploymentHeaders(),
  });
  try {
    await signInUser(strangerContext.request, testRun.stranger);
    const strangerPage = await strangerContext.newPage();
    await strangerPage.goto(ORGANIZATIONS_PATH);
    await expect(
      strangerPage.getByRole("heading", { exact: true, name: "Organizaciones" })
    ).toBeVisible();
    await expect(strangerPage.getByText(name, { exact: true })).toHaveCount(0);
  } finally {
    await strangerContext.close();
  }
});
