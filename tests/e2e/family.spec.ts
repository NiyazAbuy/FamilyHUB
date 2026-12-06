import { expect, test } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  createFamilyViaUi,
  createInvitationLink,
  devLogin,
  familyIdOf,
  originHeaders,
  uniqueName,
} from "./helpers";

test.describe("Family spaces", () => {
  test("redirects unauthenticated users to login and back", async ({ page }, testInfo) => {
    await page.goto("/family");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Ffamily$/);
    await expect(page.getByRole("heading", { name: ru.Login.title })).toBeVisible();

    await devLogin(page, uniqueName(testInfo, "Гость"), page.url());
    // A new user without a family is sent to onboarding.
    await expect(page).toHaveURL(/\/onboarding$/);
  });

  test("two users sign in and join the same family", async ({ browser }, testInfo) => {
    const aliceContext = await browser.newContext();
    const bobContext = await browser.newContext();
    const carolContext = await browser.newContext();
    const alice = await aliceContext.newPage();
    const bob = await bobContext.newPage();
    const carol = await carolContext.newPage();

    const familyName = uniqueName(testInfo, "Семья");
    const aliceName = uniqueName(testInfo, "Алиса");
    const bobName = uniqueName(testInfo, "Борис");

    await devLogin(alice, aliceName);
    await createFamilyViaUi(alice, familyName);
    await expect(alice.getByText("1 участник")).toBeVisible();
    const link = await createInvitationLink(alice);

    // Bob opens the link, is asked to sign in, and returns to the invitation.
    await bob.goto(link);
    await expect(bob.getByText(`Вас приглашают в семью «${familyName}».`)).toBeVisible();
    await bob.getByRole("link", { name: ru.Invite.login }).click();
    await expect(bob).toHaveURL(/\/login\?returnTo=/);
    await bob.getByLabel(ru.Login.devNameLabel).fill(bobName);
    await bob.getByRole("button", { name: ru.Login.devSubmit }).click();
    await expect(bob).toHaveURL(/\/invite\//);

    await bob.getByRole("button", { name: ru.Invite.accept }).click();
    await expect(bob.getByText(ru.Invite.acceptedTitle)).toBeVisible();
    await bob.getByRole("link", { name: ru.Invite.goToFamily }).click();
    await expect(bob.getByText("2 участника")).toBeVisible();
    await expect(bob.getByText(aliceName)).toBeVisible();

    await alice.reload();
    await expect(alice.getByText("2 участника")).toBeVisible();
    await expect(alice.getByText(bobName)).toBeVisible();
    await expect(alice.getByText(ru.Family.noPending)).toBeVisible();

    // The single-use link no longer works for anyone else.
    await carol.goto(link);
    await expect(carol.getByText(ru.Invite.status.ALREADY_USED)).toBeVisible();

    await Promise.all([aliceContext.close(), bobContext.close(), carolContext.close()]);
  });

  test("a revoked invitation cannot be accepted", async ({ browser }, testInfo) => {
    const aliceContext = await browser.newContext();
    const alice = await aliceContext.newPage();
    await devLogin(alice, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(alice, uniqueName(testInfo, "Семья"));
    const link = await createInvitationLink(alice);

    alice.once("dialog", (dialog) => dialog.accept());
    await alice.getByRole("button", { name: ru.Family.revoke }).click();
    await expect(alice.getByText(ru.Family.noPending)).toBeVisible();

    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    await guest.goto(link);
    await expect(guest.getByText(ru.Invite.status.REVOKED)).toBeVisible();

    await Promise.all([aliceContext.close(), guestContext.close()]);
  });

  test("an invitation opened inside Telegram suggests a regular browser", async ({
    browser,
  }, testInfo) => {
    const aliceContext = await browser.newContext();
    const alice = await aliceContext.newPage();
    await devLogin(alice, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(alice, uniqueName(testInfo, "Семья"));
    const link = await createInvitationLink(alice);

    // A regular browser shows no hint.
    const plainContext = await browser.newContext();
    const plain = await plainContext.newPage();
    await plain.goto(link);
    await expect(plain.getByRole("link", { name: ru.Invite.login })).toBeVisible();
    await expect(plain.getByRole("heading", { name: ru.InAppBrowser.title })).toHaveCount(0);

    // Telegram's in-app browser exposes TelegramWebviewProxy.
    const telegramContext = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await telegramContext.addInitScript(() => {
      Object.assign(window, { TelegramWebviewProxy: { postEvent: () => undefined } });
    });
    const inTelegram = await telegramContext.newPage();
    await inTelegram.goto(link);
    await expect(inTelegram.getByRole("heading", { name: ru.InAppBrowser.title })).toBeVisible();
    await inTelegram.getByRole("button", { name: ru.InAppBrowser.copy }).click();
    await expect(inTelegram.getByRole("button", { name: ru.InAppBrowser.copied })).toBeVisible();
    expect(await inTelegram.evaluate(() => navigator.clipboard.readText())).toBe(link);
    // Signing in is still offered.
    await expect(inTelegram.getByRole("link", { name: ru.Invite.login })).toBeVisible();

    await Promise.all([aliceContext.close(), plainContext.close(), telegramContext.close()]);
  });

  test("an unknown invitation link shows a clear message", async ({ page }) => {
    await page.goto(`/invite/${"x".repeat(43)}`);
    await expect(page.getByText(ru.Invite.status.NOT_FOUND)).toBeVisible();
  });

  test("cross-family access is denied", async ({ browser, baseURL }, testInfo) => {
    const aliceContext = await browser.newContext();
    const malloryContext = await browser.newContext();
    const alice = await aliceContext.newPage();
    const mallory = await malloryContext.newPage();

    await devLogin(alice, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(alice, uniqueName(testInfo, "Семья Алисы"));
    const aliceFamilyId = await familyIdOf(aliceContext.request);

    await devLogin(mallory, uniqueName(testInfo, "Мэллори"));
    await createFamilyViaUi(mallory, uniqueName(testInfo, "Семья Мэллори"));
    const api = malloryContext.request;
    const headers = originHeaders(baseURL);

    expect((await api.get(`/api/v1/families/${aliceFamilyId}`)).status()).toBe(404);
    expect((await api.get(`/api/v1/families/${aliceFamilyId}/members`)).status()).toBe(404);
    expect((await api.get(`/api/v1/families/${aliceFamilyId}/invitations`)).status()).toBe(404);
    expect(
      (
        await api.post(`/api/v1/families/${aliceFamilyId}/invitations`, { headers, data: {} })
      ).status(),
    ).toBe(404);
    expect(
      (
        await api.patch(`/api/v1/families/${aliceFamilyId}`, { headers, data: { name: "Взлом" } })
      ).status(),
    ).toBe(404);
    expect(
      (
        await api.put("/api/v1/session/active-family", {
          headers,
          data: { familyId: aliceFamilyId },
        })
      ).status(),
    ).toBe(404);

    // Mallory's family page still shows only her own family.
    await mallory.goto("/family");
    await expect(mallory.getByText("1 участник")).toBeVisible();

    await Promise.all([aliceContext.close(), malloryContext.close()]);
  });

  test("state-changing requests without a trusted Origin are rejected", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await devLogin(page, uniqueName(testInfo, "Алиса"));
    await expect(page).toHaveURL(/\/onboarding$/);

    const noOrigin = await context.request.post("/api/v1/families", { data: { name: "Семья" } });
    expect(noOrigin.status()).toBe(403);
    const foreign = await context.request.post("/api/v1/families", {
      headers: { origin: "https://evil.example" },
      data: { name: "Семья" },
    });
    expect(foreign.status()).toBe(403);
    const settings = await context.request.patch("/api/v1/me/settings", {
      headers: { origin: "https://evil.example" },
      data: { theme: "DARK" },
    });
    expect(settings.status()).toBe(403);

    await context.close();
  });

  test("logout revokes the session", async ({ browser }, testInfo) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await devLogin(page, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));

    const sessionCookie = (await context.cookies()).find((cookie) => cookie.name === "fh_session");
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.sameSite).toBe("Lax");

    await page.goto("/profile");
    await page.getByRole("button", { name: ru.Profile.logout }).click();
    await expect(page).toHaveURL(/\/login/);

    // Replaying the old cookie no longer works: the session was revoked server-side.
    const replay = await browser.newContext();
    await replay.addCookies([{ ...sessionCookie!, expires: -1 }]);
    expect((await replay.request.get("/api/v1/auth/me")).status()).toBe(401);

    await page.goto("/family");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Ffamily$/);

    await Promise.all([context.close(), replay.close()]);
  });
});
