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

  test("morning summary, quiet hours and shopping messages are saved", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await page.goto("/settings");
    const t = ru.NotificationSettings;
    await expect(page.getByRole("heading", { name: t.title })).toBeVisible();
    const saved = () =>
      page.waitForResponse(
        (response) => response.url().endsWith("/api/v1/me/settings") && response.ok(),
      );

    // Defaults: summary at 08:00, quiet 23:00–08:00, shopping messages on.
    const digest = page.getByRole("switch", { name: t.digest });
    await expect(digest).toBeChecked();
    await expect(page.getByLabel(t.digestTime, { exact: true })).toHaveValue("08:00");
    await expect(page.getByLabel(t.quietStart, { exact: true })).toHaveValue("23:00");
    await expect(page.getByLabel(t.quietEnd, { exact: true })).toHaveValue("08:00");

    let save = saved();
    await page.getByLabel(t.quietStart, { exact: true }).fill("22:30");
    await page.getByLabel(t.quietStart, { exact: true }).press("Enter");
    await save;
    save = saved();
    await page.getByRole("switch", { name: t.shopping }).uncheck();
    await save;
    await expect(page.getByRole("status").filter({ hasText: t.saved })).toBeVisible();

    // Equal start and end are refused and the previous value comes back.
    await page.getByLabel(t.quietEnd, { exact: true }).fill("22:30");
    await page.getByLabel(t.quietEnd, { exact: true }).press("Enter");
    await expect(page.getByText(t.quietEmpty)).toBeVisible();
    await expect(page.getByLabel(t.quietEnd, { exact: true })).toHaveValue("08:00");

    await page.reload();
    await expect(page.getByLabel(t.quietStart, { exact: true })).toHaveValue("22:30");
    await expect(page.getByRole("switch", { name: t.shopping })).not.toBeChecked();
  });

  test("the webhook is closed without a configured bot and secret", async ({ request }) => {
    const response = await request.post("/api/v1/webhooks/telegram", {
      data: { update_id: 1, message: { message_id: 1, chat: { id: 1, type: "private" } } },
    });
    expect(response.status()).toBe(404);
  });
});
