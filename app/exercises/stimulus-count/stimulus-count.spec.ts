import { expect } from "@playwright/test";
import { publicTest as test } from "@/tests/support/fixtures";

test("count three shapes, then submit an incorrect count", async ({ page }) => {
  const start = page.getByRole("button", { name: "Empezar", exact: true });
  await test.step("Configure", async () => {
    await page.goto("/exercises/stimulus-count/config");
    await page.getByLabel("Número de ensayos", { exact: true }).fill("2");
    await page.getByLabel("Mínimo de estímulos").fill("3");
    await page.getByLabel("Máximo de estímulos").fill("3");
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await expect(start).toBeVisible();
  });
  await test.step("Execute", async () => {
    await start.click();
    const answer = page.getByRole("textbox");
    await expect(page.getByTestId("stimulus")).toHaveCount(3);
    await answer.fill("3");
    await answer.press("Enter");
    await expect(answer).toHaveValue("");
    await answer.fill("2");
    await answer.press("Enter");
  });
  await test.step("Verify results", async () => {
    await expect(
      page.getByText("Resultados: Conteo de Estímulos")
    ).toBeVisible();
    await expect(page.getByText("1/2", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Tabla" }).click();
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows.nth(1).getByRole("cell")).toContainText([
      "1",
      "3",
      "3",
      "Sí",
    ]);
    await expect(rows.nth(2).getByRole("cell")).toContainText([
      "2",
      "3",
      "2",
      "No",
    ]);
  });
});
