import { expect, test } from "@playwright/test";

import ru from "../../messages/ru.json";

test.describe("Home page", () => {
  test("renders in Russian by default", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expect(page).toHaveTitle(ru.Metadata.title);
    await expect(page.getByRole("heading", { level: 1, name: ru.HomePage.title })).toBeVisible();
    await expect(page.getByText(ru.HomePage.subtitle)).toBeVisible();
    await expect(page.getByText(ru.HomePage.statusTitle)).toBeVisible();
  });

  test("has no horizontal page overflow", async ({ page }) => {
    await page.goto("/");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
