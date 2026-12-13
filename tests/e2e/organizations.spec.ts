import { expect } from "@playwright/test";
import { test } from "@/tests/support/fixtures";

const ORGANIZATIONS_PATH = "/dashboard/organizations";

test("an organization stays private until the owner adds the second user", async ({
  page,
  openAsStranger,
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

  const url = page.url();
  const strangerPage =
    await test.step("Deny list and direct access to a non-member", async () => {
      const other = await openAsStranger(ORGANIZATIONS_PATH);
      await expect(
        other.getByRole("heading", { exact: true, name: "Organizaciones" })
      ).toBeVisible();
      await expect(other.getByText(name, { exact: true })).toHaveCount(0);
      await other.goto(url);
      await expect(
        other.getByRole("heading", { name: "404", exact: true })
      ).toBeVisible();
      await expect(other.getByText(name, { exact: true })).toHaveCount(0);
      return other;
    });

  await test.step("Grant member access without management privileges", async () => {
    await page.getByRole("button", { name: "Añadir usuario" }).click();
    await dialog.getByLabel("Email del usuario").fill(testRun.stranger.email);
    await dialog.getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(dialog).toBeHidden();
    await strangerPage.reload();
    await expect(
      strangerPage.getByRole("heading", { name, exact: true })
    ).toBeVisible();
    await expect(
      strangerPage.getByRole("button", { name: "Añadir usuario" })
    ).toHaveCount(0);
  });
});
