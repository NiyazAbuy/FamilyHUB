import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import { createFamilyViaUi, createInvitationLink, devLogin, uniqueName } from "./helpers";

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

test.describe("Pages", () => {
  test("the login page renders in Russian", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login\?returnTo=%2F$/);

    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expect(page).toHaveTitle(ru.Metadata.title);
    await expect(page.getByRole("heading", { level: 1, name: ru.Login.title })).toBeVisible();
    // Telegram is not configured in E2E, which the page states clearly.
    await expect(page.getByText(ru.Login.telegramUnavailable)).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("the home page greets the signed-in user", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "Анна");
    const familyName = uniqueName(testInfo, "Семья");
    await devLogin(page, name);
    await createFamilyViaUi(page, familyName);

    await page.goto("/");
    await expect(page.getByText(`Здравствуйте, ${name}!`)).toBeVisible();
    await expect(page.getByText(`Текущая семья: ${familyName}`)).toBeVisible();
    await expect(page.getByText(ru.HomePage.statusTitle)).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("signed-in pages have no horizontal overflow", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await expect(page).toHaveURL(/\/onboarding$/);
    await expectNoHorizontalOverflow(page);

    await createFamilyViaUi(page, uniqueName(testInfo, "Семья с очень длинным названием"));
    const link = await createInvitationLink(page);
    await expectNoHorizontalOverflow(page);

    await page.goto("/profile");
    await expect(page.getByRole("button", { name: ru.Profile.logout })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto(link);
    await expect(page.getByRole("button", { name: ru.Invite.accept })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
