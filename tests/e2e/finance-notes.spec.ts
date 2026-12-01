import { expect, test } from "@playwright/test";

import ru from "../../messages/ru.json";

import { createFamilyViaUi, devLogin, familyOfTwo, uniqueName } from "./helpers";

test.describe("Finance", () => {
  test("a manual expense updates the month totals and the history", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await page.goto("/finance");
    await expect(page.getByRole("heading", { name: ru.Finance.emptyTitle })).toBeVisible();

    await page.getByRole("button", { name: ru.Finance.manage.open }).click();
    await page.getByRole("button", { name: ru.Finance.manage.defaults }).click();
    const manage = page.getByRole("dialog");
    await expect(manage.getByText("Продукты", { exact: true })).toBeVisible();
    await manage.getByLabel("Бюджет для «Продукты»").fill("1000");
    await manage
      .getByRole("listitem")
      .filter({ hasText: "Продукты" })
      .getByRole("button", { name: ru.Finance.manage.saveBudget })
      .click();
    await expect(manage.getByText(ru.Finance.manage.budgetSaved)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: ru.Finance.addExpense }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Сумма, RUB").fill("250,50");
    await form.getByLabel(ru.Finance.form.categoryLabel).selectOption({ label: "Продукты" });
    await form.getByRole("button", { name: ru.Finance.form.submitCreate }).click();
    await expect(form).toBeHidden();

    // 250,50 of a 1 000 budget: the totals use exact decimals.
    await expect(page.getByText(/250,50\s₽/).first()).toBeVisible();
    await expect(page.getByText(/1\s000\s₽/).first()).toBeVisible();

    await page.goto("/activity");
    await expect(page.getByText(/Добавлен расход 250,50\s₽ · Продукты/)).toBeVisible();
  });
});

test.describe("Notes", () => {
  test("private notes stay private and family notes are shared", async ({ browser }, testInfo) => {
    const { anna, bob } = await familyOfTwo(browser, testInfo);

    const create = async (title: string, isPrivate: boolean) => {
      await anna.goto("/notes");
      await anna.getByRole("button", { name: ru.Notes.newNote }).click();
      const dialog = anna.getByRole("dialog");
      await dialog.getByLabel(ru.Notes.form.titleLabel).fill(title);
      await dialog.getByLabel(ru.Notes.form.contentLabel).fill(`Текст: ${title}`);
      await dialog.getByLabel(ru.Notes.form.tagsLabel).fill("дом, важное");
      if (isPrivate) {
        await dialog
          .getByLabel(ru.Notes.form.visibilityLabel)
          .selectOption({ label: ru.Notes.form.visibility.PRIVATE });
      }
      await dialog.getByRole("button", { name: ru.Notes.form.submitCreate }).click();
      await expect(anna.getByRole("heading", { level: 1, name: title })).toBeVisible();
      return anna.url();
    };
    const privateUrl = await create("Подарок для Бориса", true);
    await create("Пароль от Wi-Fi", false);

    await bob.goto("/notes");
    await expect(bob.getByRole("link", { name: /Пароль от Wi-Fi/ })).toBeVisible();
    await expect(bob.getByRole("link", { name: /Подарок для Бориса/ })).toHaveCount(0);
    await bob.getByLabel(ru.Notes.searchLabel).fill("Подарок");
    await expect(bob.getByText(ru.Notes.nothingFound)).toBeVisible();
    await bob.goto(privateUrl);
    await expect(bob.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();

    await anna.goto("/notes");
    await anna.getByRole("button", { name: "#важное" }).click();
    await expect(anna.getByRole("link", { name: /Подарок для Бориса/ })).toBeVisible();

    await bob.goto("/activity");
    await expect(bob.getByText("Новая заметка «Пароль от Wi-Fi»")).toBeVisible();
    await expect(bob.getByText(/Подарок/)).toHaveCount(0);

    await anna.context().close();
    await bob.context().close();
  });
});
