import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  createFamilyViaUi,
  devLogin,
  familyIdOf,
  familyOfTwo,
  openEventForm,
  openQuickAdd,
  originHeaders,
  runWorkerOnce,
  uniqueName,
} from "./helpers";

function moscowDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(date);
}

async function openNewEvent(page: Page) {
  await page.goto("/plan");
  return openEventForm(page);
}

test.describe("Calendar", () => {
  test("an event with a participant is shown to both members", async ({ browser }, testInfo) => {
    const { anna, bob, bobName } = await familyOfTwo(browser, testInfo);
    const dialog = await openNewEvent(anna);
    await dialog.getByLabel(ru.Calendar.form.titleLabel).fill("Родительское собрание");
    await dialog.getByLabel(ru.Calendar.form.startDateLabel, { exact: true }).fill(moscowDate());
    await dialog.getByLabel(ru.Calendar.form.startTimeLabel).fill("18:00");
    await dialog.getByLabel(bobName).check();
    await dialog.getByLabel(ru.Calendar.offsets.at60).check();
    await dialog.getByRole("button", { name: ru.Calendar.form.submitCreate }).click();

    await expect(
      anna.getByRole("heading", { level: 1, name: "Родительское собрание" }),
    ).toBeVisible();
    await expect(anna.getByText(/18:00–19:00/).filter({ visible: true })).toBeVisible();
    await expect(
      anna.getByText(ru.Calendar.offsets.at60, { exact: true }).filter({ visible: true }),
    ).toBeVisible();

    await bob.goto("/plan");
    await expect(bob.getByRole("link", { name: /Родительское собрание/ })).toBeVisible();

    await anna.context().close();
    await bob.context().close();
  });

  test("all-day events and birthdays keep their dates", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    const today = moscowDate();

    let dialog = await openNewEvent(page);
    await dialog
      .getByLabel(ru.Calendar.form.kindLabel)
      .selectOption({ label: ru.Calendar.kinds.BIRTHDAY });
    await dialog.getByLabel(ru.Calendar.form.birthdayNameLabel).fill("Бабушка Нина");
    await dialog.getByLabel(ru.Calendar.form.birthdayDateLabel).fill(`1950-${today.slice(5)}`);
    await dialog.getByRole("button", { name: ru.Calendar.form.submitCreate }).click();
    const age = Number(today.slice(0, 4)) - 1950;
    await expect(page.getByText(`исполняется ${age}`).filter({ visible: true })).toBeVisible();

    dialog = await openNewEvent(page);
    await dialog.getByLabel(ru.Calendar.form.titleLabel).fill("Поездка на дачу");
    await dialog.getByLabel(ru.Calendar.form.allDayLabel).check();
    await dialog.getByLabel(ru.Calendar.form.startDateLabel, { exact: true }).fill(today);
    await dialog.getByRole("button", { name: ru.Calendar.form.submitCreate }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Поездка на дачу" })).toBeVisible();
    await expect(
      page.getByText(new RegExp(`· ${ru.Calendar.allDay}`)).filter({ visible: true }),
    ).toBeVisible();

    await page.goto("/plan?view=month");
    await expect(page.getByRole("link", { name: /Поездка на дачу/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Бабушка Нина/ })).toBeVisible();
    // Both are today, so «Сегодня» lists them under «Важно».
    await page.goto("/");
    await expect(
      page.getByRole("main").getByRole("link", { name: /Поездка на дачу/ }),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /Бабушка Нина/ })).toBeVisible();
  });

  test("recurring edits ask for the scope", async ({ page, baseURL }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    const familyId = await familyIdOf(page.request);
    const start = moscowDate(1);
    const created = await page.request.post(`/api/v1/families/${familyId}/calendar-events`, {
      headers: originHeaders(baseURL),
      data: {
        title: "Зарядка",
        startDate: start,
        startTime: "08:00",
        recurrence: { freq: "DAILY", interval: 1 },
      },
    });
    const { id } = (await created.json()).data;

    // Change only the second occurrence.
    await page.goto(`/calendar/events/${id}?date=${moscowDate(2)}`);
    await page.getByRole("button", { name: ru.Calendar.detail.edit }).click();
    const dialog = page.getByRole("dialog").first();
    await dialog.getByLabel(ru.Calendar.form.titleLabel).fill("Зарядка в парке");
    await dialog.getByRole("button", { name: ru.Calendar.form.submitEdit }).click();
    await page.getByRole("button", { name: ru.Calendar.scope.THIS_OCCURRENCE }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Зарядка в парке" })).toBeVisible();

    // Delete the fourth occurrence and everything after it.
    await page.goto(`/calendar/events/${id}?date=${moscowDate(4)}`);
    await page.getByRole("button", { name: ru.Calendar.detail.delete }).click();
    await page.getByRole("button", { name: ru.Calendar.scope.THIS_AND_FUTURE }).click();
    await expect(page).toHaveURL(/\/plan\?view=month$/);

    const list = await page.request.get(
      `/api/v1/families/${familyId}/calendar-events?from=${start}&to=${moscowDate(10)}`,
    );
    const { occurrences } = (await list.json()).data as {
      occurrences: { title: string; startDate: string }[];
    };
    expect(occurrences.map((o) => `${o.startDate} ${o.title}`)).toEqual([
      `${moscowDate(1)} Зарядка`,
      `${moscowDate(2)} Зарядка в парке`,
      `${moscowDate(3)} Зарядка`,
    ]);
  });

  test("private and foreign events cannot be opened", async ({ browser, baseURL }, testInfo) => {
    const { anna, bob } = await familyOfTwo(browser, testInfo);
    const familyId = await familyIdOf(anna.request);
    const response = await anna.request.post(`/api/v1/families/${familyId}/calendar-events`, {
      headers: originHeaders(baseURL),
      data: { title: "Сюрприз", visibility: "PRIVATE", allDay: true, startDate: moscowDate(3) },
    });
    const { id } = (await response.json()).data;

    await bob.goto(`/calendar/events/${id}`);
    await expect(bob.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
    expect((await bob.request.get(`/api/v1/events/${id}`)).status()).toBe(404);

    await anna.context().close();
    await bob.context().close();
  });
});

test.describe("Reminders and notifications", () => {
  test("a personal reminder can be added and is refused in the past", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await page.goto("/plan");
    const sheet = await openQuickAdd(page, "reminder");

    await sheet.getByLabel(ru.QuickAdd.reminder.titleLabel).fill("Позвонить маме");
    await sheet.getByLabel(ru.QuickAdd.dateLabel).fill(moscowDate(1));
    await sheet.getByLabel(ru.QuickAdd.timeLabel).fill("10:00");
    await sheet.getByRole("button", { name: ru.QuickAdd.submit, exact: true }).click();
    await expect(sheet.getByText("Напоминание «Позвонить маме» добавлено.")).toBeVisible();

    await sheet.getByLabel(ru.QuickAdd.reminder.titleLabel).fill("Вчерашнее");
    await sheet.getByLabel(ru.QuickAdd.dateLabel).fill(moscowDate(-1));
    await sheet.getByLabel(ru.QuickAdd.timeLabel).fill("10:00");
    await sheet.getByRole("button", { name: ru.QuickAdd.submit, exact: true }).click();
    await expect(sheet.getByText(ru.Reminders.reasons.REMINDER_IN_PAST)).toBeVisible();
    // The input is kept after the error.
    await expect(sheet.getByLabel(ru.QuickAdd.reminder.titleLabel)).toHaveValue("Вчерашнее");

    // The reminder is in «План» for tomorrow.
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: ru.Reminders.edit.replace("{title}", "Позвонить маме") }),
    ).toBeVisible();
  });

  test("the worker delivers an assignment to the bell and the inbox", async ({
    browser,
    baseURL,
  }, testInfo) => {
    const { anna, bob } = await familyOfTwo(browser, testInfo);
    const familyId = await familyIdOf(anna.request);
    const members = (await (await anna.request.get(`/api/v1/families/${familyId}/members`)).json())
      .data as { userId: string; firstName: string | null }[];
    const bobId = members.find((m) => m.firstName?.startsWith("Борис"))?.userId;
    expect(bobId).toBeTruthy();
    await anna.request.post(`/api/v1/families/${familyId}/tasks`, {
      headers: originHeaders(baseURL),
      data: { title: "Вынести мусор", assigneeIds: [bobId] },
    });

    runWorkerOnce();

    await bob.goto("/plan");
    const bell = bob.getByRole("link", { name: /Уведомления: 1 новое/ }).locator("visible=true");
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(bob.getByText(ru.Notifications.types.TASK_ASSIGNED)).toBeVisible();
    await bob.getByRole("link", { name: /Вынести мусор/ }).click();
    await expect(bob.getByRole("heading", { level: 1, name: "Вынести мусор" })).toBeVisible();
    await expect(
      bob
        .getByRole("link", { name: ru.Notifications.bellLabel, exact: true })
        .locator("visible=true"),
    ).toBeVisible();

    await anna.context().close();
    await bob.context().close();
  });
});
