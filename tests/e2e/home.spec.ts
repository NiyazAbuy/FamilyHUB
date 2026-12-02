import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  createFamilyViaUi,
  createInvitationLink,
  devLogin,
  familyIdOf,
  originHeaders,
  uniqueName,
} from "./helpers";

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

const SIGNED_IN_ROUTES = [
  "/",
  "/shopping",
  "/shopping/catalog",
  "/shopping/templates",
  "/shopping/history",
  "/shopping/lists",
  "/plan",
  "/plan?view=month",
  "/notifications",
  "/inventory",
  "/inventory/expiring",
  "/finance",
  "/notes",
  "/activity",
  "/settings",
  "/family",
  "/profile",
  "/more",
];

// Visible text must be Russian: no word made only of Latin letters, except
// the brand name, Telegram, and the UTC offset in time zone names.
async function expectRussianText(page: Page) {
  const text = await page.locator("body").innerText();
  const latinWords = (text.match(/\b[A-Za-z]{3,}\b/g) ?? []).filter(
    (word) => !["Family", "Hub", "Telegram", "UTC"].includes(word),
  );
  expect(latinWords, `non-Russian words on ${page.url()}`).toEqual([]);
}

function isMobile(page: Page) {
  return (page.viewportSize()?.width ?? 1280) < 768;
}

async function signUpWithFamily(page: Page, testInfo: Parameters<typeof uniqueName>[0]) {
  const name = uniqueName(testInfo, "Анна");
  const familyName = uniqueName(testInfo, "Семья");
  await devLogin(page, name);
  await createFamilyViaUi(page, familyName);
  return { name, familyName };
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
    await expectRussianText(page);
  });

  test("«Сегодня» shows what needs attention, what is coming and what to buy", async ({
    page,
    baseURL,
  }, testInfo) => {
    const { familyName } = await signUpWithFamily(page, testInfo);

    // A new family: nothing to do yet, and a hint to invite relatives.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: ru.HomePage.title })).toBeVisible();
    await expect(page.getByText(ru.HomePage.allClearTitle)).toBeVisible();
    await expect(page.getByText(`В семье «${familyName}» пока только вы.`)).toBeVisible();

    const familyId = await familyIdOf(page.request);
    const headers = originHeaders(baseURL);
    const inDays = (days: number) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(
        new Date(Date.now() + days * 86_400_000),
      );
    await page.request.post(`/api/v1/families/${familyId}/tasks`, {
      headers,
      data: { title: "Оплатить квартиру", dueDate: inDays(-1), priority: "URGENT" },
    });
    await page.request.post(`/api/v1/families/${familyId}/tasks`, {
      headers,
      data: { title: "Когда-нибудь", priority: "LOW" },
    });
    await page.request.post(`/api/v1/families/${familyId}/calendar-events`, {
      headers,
      data: { title: "День рождения мамы", kind: "BIRTHDAY", allDay: true, startDate: inDays(3) },
    });
    const list = await (
      await page.request.post(`/api/v1/families/${familyId}/shopping-lists`, {
        headers,
        data: { title: "Продукты" },
      })
    ).json();
    await page.request.post(`/api/v1/shopping-lists/${list.data.id}/items`, {
      headers,
      data: { name: "Хлеб" },
    });

    await page.reload();
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: ru.HomePage.important })).toBeVisible();
    await expect(main.getByRole("link", { name: /Оплатить квартиру/ })).toBeVisible();
    // Not urgent and without a date: only in «План».
    await expect(main.getByRole("link", { name: /Когда-нибудь/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: /День рождения мамы/ })).toContainText(
      "через 3 дня",
    );
    await expect(main.getByRole("heading", { name: "Купить · 1" })).toBeVisible();
    await expect(main.getByText("Хлеб", { exact: true })).toBeVisible();

    // Done right from «Сегодня».
    await main.getByRole("button", { name: "Выполнить «Оплатить квартиру»" }).click();
    await expect(main.getByRole("link", { name: /Оплатить квартиру/ })).toHaveCount(0);

    await main.getByRole("link", { name: "1 купить" }).click();
    await expect(page).toHaveURL(/\/shopping$/);
    await expect(page.getByRole("button", { name: "Изменить «Хлеб»" })).toBeVisible();
  });

  test("every signed-in page is Russian and has no horizontal overflow", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await expect(page).toHaveURL(/\/onboarding$/);
    await expectNoHorizontalOverflow(page);

    await createFamilyViaUi(page, uniqueName(testInfo, "Семья с очень длинным названием"));
    const link = await createInvitationLink(page);
    await expectNoHorizontalOverflow(page);

    for (const route of SIGNED_IN_ROUTES) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectRussianText(page);
    }

    await page.goto(link);
    await expect(page.getByRole("button", { name: ru.Invite.accept })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("unknown pages show a Russian not-found page", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
  });
});

test.describe("Navigation", () => {
  test("main navigation reaches every section", async ({ page }, testInfo) => {
    await signUpWithFamily(page, testInfo);
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: ru.Nav.mainLabel }).locator("visible=true");

    for (const key of ["shopping", "plan"] as const) {
      await nav.getByRole("link", { name: ru.Nav[key] }).click();
      await expect(page).toHaveURL(new RegExp(`/${key}$`));
      await expect(page.getByRole("heading", { level: 1, name: ru.Nav[key] })).toBeVisible();
      await expect(nav.getByRole("link", { name: ru.Nav[key] })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }

    // The old addresses lead to «План».
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/plan$/);
    await page.goto("/calendar");
    await expect(page).toHaveURL(/\/plan\?view=month$/);
    await page.goto("/reminders");
    await expect(page).toHaveURL(/\/plan$/);

    // "Ещё" groups the secondary sections on mobile; the sidebar lists them on desktop.
    if (isMobile(page)) {
      await nav.getByRole("link", { name: ru.Nav.more }).click();
      await expect(page).toHaveURL(/\/more$/);
      await page.getByRole("link", { name: ru.Nav.inventory }).click();
    } else {
      await nav.getByRole("link", { name: ru.Nav.inventory }).click();
    }
    await expect(page).toHaveURL(/\/inventory$/);
    await expect(page.getByRole("heading", { level: 1, name: ru.Nav.inventory })).toBeVisible();

    await nav.getByRole("link", { name: ru.Nav.home }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("placeholder sections still require sign-in", async ({ page }) => {
    await page.goto("/shopping");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fshopping$/);
  });
});

test.describe("Theme", () => {
  test("the chosen theme applies immediately and persists", async ({ page }, testInfo) => {
    await signUpWithFamily(page, testInfo);
    await page.goto("/settings");
    const html = page.locator("html");
    const saved = () =>
      page.waitForResponse(
        (response) => response.url().endsWith("/api/v1/me/settings") && response.ok(),
      );

    let save = saved();
    await page.getByText(ru.Settings.themes.DARK).click();
    await save;
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: ru.Settings.themes.DARK })).toBeChecked();

    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: ru.Settings.themes.DARK })).toBeChecked();

    // The preference is stored in the profile, so a fresh browser storage
    // (another device) picks it up after sign-in.
    await page.evaluate(() => window.localStorage.clear());
    await page.goto("/");
    await expect(html).toHaveClass(/\bdark\b/);

    await page.goto("/settings");
    save = saved();
    await page.getByText(ru.Settings.themes.LIGHT).click();
    await save;
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  test("the system theme follows the device setting", async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await signUpWithFamily(page, testInfo);
    await page.goto("/settings");
    await expect(page.getByRole("radio", { name: ru.Settings.themes.SYSTEM })).toBeChecked();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  });
});
