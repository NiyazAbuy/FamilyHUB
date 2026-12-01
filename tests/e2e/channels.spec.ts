import { expect, test } from "@playwright/test";

import ru from "../../messages/ru.json";

import { createFamilyViaUi, devLogin, uniqueName } from "./helpers";

test.describe("Notification channels", () => {
  test("settings explain channels that are not configured", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await page.goto("/profile");
    await page.getByRole("link", { name: ru.Profile.telegramLink }).click();
    await expect(page).toHaveURL(/\/settings#notifications$/);
    await expect(page.getByRole("heading", { name: ru.Channels.title, exact: true })).toBeVisible();
    await expect(page.getByText(ru.Channels.telegramNotConfigured)).toBeVisible();
    await expect(page.getByText(ru.Channels.pushNotConfigured)).toBeVisible();
  });

  test("the webhook is closed without a configured bot and secret", async ({ request }) => {
    const response = await request.post("/api/v1/webhooks/telegram", {
      data: { update_id: 1, message: { message_id: 1, chat: { id: 1, type: "private" } } },
    });
    expect(response.status()).toBe(404);
  });
});
