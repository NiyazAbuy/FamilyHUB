import { expect, test, type Page, type TestInfo } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  createFamilyViaUi,
  devLogin,
  familyIdOf,
  familyOfTwo,
  openQuickAdd,
  openTaskForm,
  originHeaders,
  uniqueName,
} from "./helpers";

async function signUp(page: Page, testInfo: TestInfo, name = "Анна") {
  const userName = uniqueName(testInfo, name);
  await devLogin(page, userName);
  await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
  return userName;
}

async function createTask(
  page: Page,
  title: string,
  options: { assignee?: string; dueDate?: string; repeat?: string; private?: boolean } = {},
) {
  await page.goto("/plan");
  const dialog = await openTaskForm(page);
  await dialog.getByLabel(ru.Tasks.form.titleLabel).fill(title);
  if (options.dueDate) await dialog.getByLabel(ru.Tasks.form.dueDateLabel).fill(options.dueDate);
  if (options.repeat) {
    await dialog.getByLabel(ru.Tasks.form.recurrenceLabel).selectOption({ label: options.repeat });
  }
  if (options.private) {
    await dialog
      .getByLabel(ru.Tasks.form.visibilityLabel)
      .selectOption({ label: ru.Tasks.form.visibility.PRIVATE });
  }
  if (options.assignee) await dialog.getByLabel(options.assignee).check();
  await dialog.getByRole("button", { name: ru.Tasks.form.submitCreate }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return page.url();
}

function todayInMoscow() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date());
}

test.describe("Tasks", () => {
  test("a task is assigned to another member who starts it and comments", async ({
    browser,
  }, testInfo) => {
    const { anna, bob, bobName } = await familyOfTwo(browser, testInfo);
    const taskUrl = await createTask(anna, "Починить кран", { assignee: bobName });
    await expect(
      anna.getByText(bobName, { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();

    // Bob finds it in «План» under «Мои» and starts it.
    await bob.goto("/plan");
    await bob.getByRole("button", { name: ru.Plan.chips.mine, exact: true }).click();
    await bob.getByRole("link", { name: /Починить кран/ }).click();
    await bob.getByRole("button", { name: ru.Tasks.actions.start, exact: true }).click();
    await expect(bob.getByText(ru.Tasks.status.IN_PROGRESS).first()).toBeVisible();
    await bob.getByLabel(ru.Tasks.detail.commentLabel).fill("Куплю прокладку");
    await bob.getByRole("button", { name: ru.Tasks.detail.commentSubmit }).click();
    // The field is cleared only after the comment is saved.
    await expect(bob.getByLabel(ru.Tasks.detail.commentLabel)).toHaveValue("");
    await expect(bob.getByText("Куплю прокладку")).toBeVisible();

    // Anna sees the new status and comment.
    await anna.goto(taskUrl);
    await expect(anna.getByText("Куплю прокладку")).toBeVisible();
    await expect(anna.getByText(ru.Tasks.status.IN_PROGRESS).first()).toBeVisible();

    await anna.context().close();
    await bob.context().close();
  });

  test("checklist items and completion from the list", async ({ page }, testInfo) => {
    await signUp(page, testInfo);
    await createTask(page, "Собрать чемодан");
    await page.getByLabel(ru.Tasks.detail.checklistLabel).fill("Зарядка");
    await page
      .getByRole("main")
      .getByRole("button", { name: ru.Tasks.detail.checklistAdd })
      .click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/task-checklist-items/") && r.ok()),
      page.getByLabel("Отметить «Зарядка»").check(),
    ]);
    await expect(page.getByText("1/1")).toBeVisible();
    // Ticking every item does not close the task.
    await expect(page.getByText(ru.Tasks.status.NEW).first()).toBeVisible();

    await page.goto("/plan");
    await expect(page.getByText("1/1")).toBeVisible();
    await page.getByRole("button", { name: "Выполнить «Собрать чемодан»" }).click();
    await expect(page.getByText(ru.Plan.emptyTitle)).toBeVisible();

    // Completed tasks are found through the filters.
    await page.getByRole("button", { name: ru.Plan.filters }).click();
    await page
      .getByLabel(ru.Tasks.statusFilter.label)
      .selectOption({ label: ru.Tasks.statusFilter.completed });
    await page.getByRole("button", { name: ru.Plan.applyFilters }).click();
    await expect(page.getByRole("link", { name: /Собрать чемодан/ })).toBeVisible();
  });

  test("a recurring task creates exactly one next instance", async ({
    page,
    baseURL,
  }, testInfo) => {
    await signUp(page, testInfo);
    await createTask(page, "Полить цветы", {
      dueDate: todayInMoscow(),
      repeat: ru.Tasks.recurrence.DAILY,
    });
    await expect(
      page.getByText(`${ru.Tasks.detail.recurrence}: ${ru.Tasks.recurrence.DAILY}`),
    ).toBeVisible();
    const taskId = new URL(page.url()).pathname.split("/").at(-1) ?? "";

    await page.getByRole("button", { name: ru.Tasks.actions.complete }).click();
    await expect(page.getByRole("button", { name: ru.Tasks.actions.reopen })).toBeVisible();

    // Completing again after reopening does not add another instance.
    await page.getByRole("button", { name: ru.Tasks.actions.reopen }).click();
    await page.getByRole("button", { name: ru.Tasks.actions.complete }).click();
    await expect(page.getByRole("button", { name: ru.Tasks.actions.reopen })).toBeVisible();

    const familyId = await familyIdOf(page.request);
    const response = await page.request.get(
      `/api/v1/families/${familyId}/tasks?status=all&query=${encodeURIComponent("Полить")}`,
      { headers: originHeaders(baseURL) },
    );
    const { tasks } = (await response.json()).data as { tasks: { id: string; status: string }[] };
    expect(tasks).toHaveLength(2);
    expect(tasks.filter((task) => task.id !== taskId).map((task) => task.status)).toEqual(["NEW"]);

    // «План» shows the next instance (tomorrow) once.
    await page.goto("/plan");
    await expect(page.getByRole("link", { name: /Полить цветы/ })).toHaveCount(1);
  });

  test("other families and other members cannot open private or foreign tasks", async ({
    browser,
  }, testInfo) => {
    const { anna, bob } = await familyOfTwo(browser, testInfo);
    const privateUrl = await createTask(anna, "Подарок Борису", { private: true });
    const familyUrl = await createTask(anna, "Общая задача");

    await bob.goto(privateUrl);
    await expect(bob.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
    await bob.goto("/plan");
    await expect(bob.getByRole("link", { name: /Общая задача/ })).toBeVisible();
    await expect(bob.getByRole("link", { name: /Подарок Борису/ })).toHaveCount(0);

    const mallory = await (await browser.newContext()).newPage();
    await signUp(mallory, testInfo, "Мэллори");
    await mallory.goto(familyUrl);
    await expect(mallory.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
    const taskId = new URL(familyUrl).pathname.split("/").at(-1);
    expect((await mallory.request.get(`/api/v1/tasks/${taskId}`)).status()).toBe(404);

    await anna.context().close();
    await bob.context().close();
    await mallory.context().close();
  });

  test("a typed phrase becomes a dated, repeating, urgent task", async ({
    page,
    baseURL,
  }, testInfo) => {
    await signUp(page, testInfo);
    await page.goto("/plan");
    const sheet = await openQuickAdd(page, "task");
    await sheet
      .getByLabel(ru.QuickAdd.task.titleLabel)
      .fill("оплатить квартиру 25 числа каждый месяц срочно");
    // What was recognized is shown before saving.
    const preview = sheet.getByText(ru.QuickAdd.recognized).locator("..");
    await expect(preview).toContainText("«Оплатить квартиру»");
    await expect(preview).toContainText("25");
    await expect(preview).toContainText(ru.Tasks.recurrence.MONTHLY);
    await sheet.getByRole("button", { name: ru.QuickAdd.submit, exact: true }).click();
    await expect(sheet.getByText("Задача «Оплатить квартиру» добавлена.")).toBeVisible();

    const familyId = await familyIdOf(page.request);
    const response = await page.request.get(`/api/v1/families/${familyId}/tasks`, {
      headers: originHeaders(baseURL),
    });
    const { tasks } = (await response.json()).data as {
      tasks: { title: string; dueDate: string; recurring: boolean; priority: string }[];
    };
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      title: "Оплатить квартиру",
      recurring: true,
      priority: "URGENT",
    });
    expect(tasks[0]!.dueDate.slice(8)).toBe("25");
  });
});
