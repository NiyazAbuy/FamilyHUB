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

async function createList(page: Page, title: string) {
  await page.goto("/shopping");
  await page.getByLabel(ru.Shopping.lists.newListLabel).fill(title);
  await page.getByRole("button", { name: ru.Shopping.lists.create }).click();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return page.url();
}

async function addItem(page: Page, name: string, quantity?: string) {
  await page.getByLabel(ru.Shopping.add.nameLabel).fill(name);
  if (quantity) await page.getByLabel(ru.Shopping.add.quantityLabel).fill(quantity);
  await page.getByRole("button", { name: ru.Shopping.add.submit, exact: true }).click();
  await expect(itemButton(page, name)).toBeVisible();
}

const itemButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Изменить «${name}»` });
const purchaseButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Отметить «${name}» купленным` });

test.describe("Shopping", () => {
  test("free-text items can be added, bought, and returned", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await createList(page, "Продукты");

    await addItem(page, "Хлеб бородинский");
    await addItem(page, "Молоко", "2");
    await expect(page.getByText(`${ru.Shopping.list.toBuyTitle} (2)`)).toBeVisible();

    await purchaseButton(page, "Молоко").click();
    await expect(purchaseButton(page, "Молоко")).toHaveCount(0);
    await expect(page.getByText(`${ru.Shopping.list.toBuyTitle} (1)`)).toBeVisible();

    await page.getByText("Куплено и отменено (1)").click();
    await page.getByRole("button", { name: "Вернуть «Молоко» в список" }).click();
    await expect(purchaseButton(page, "Молоко")).toBeVisible();

    // A duplicate name offers to increase the quantity instead.
    await page.getByLabel(ru.Shopping.add.nameLabel).fill("молоко");
    await page.getByRole("button", { name: ru.Shopping.add.submit, exact: true }).click();
    await page.getByRole("button", { name: ru.Shopping.add.increase }).click();
    await expect(itemButton(page, "Молоко")).toContainText("3");
  });

  test("two family members see each other's changes live", async ({ browser }, testInfo) => {
    const alice = await (await browser.newContext()).newPage();
    await devLogin(alice, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(alice, uniqueName(testInfo, "Семья"));
    const invitation = await createInvitationLink(alice);
    const listUrl = await createList(alice, "Общий список");

    const bob = await (await browser.newContext()).newPage();
    await devLogin(bob, uniqueName(testInfo, "Борис"));
    await expect(bob).toHaveURL(/\/onboarding$/);
    await bob.goto(invitation);
    await bob.getByRole("button", { name: ru.Invite.accept }).click();
    await expect(bob.getByText(ru.Invite.acceptedTitle)).toBeVisible();
    await bob.goto(listUrl);
    await expect(bob.getByRole("heading", { level: 1, name: "Общий список" })).toBeVisible();

    // Alice adds; Bob sees it without reloading.
    await addItem(alice, "Яблоки");
    await expect(itemButton(bob, "Яблоки")).toBeVisible({ timeout: 10_000 });

    // Bob buys; Alice sees it move to the purchased section.
    await purchaseButton(bob, "Яблоки").click();
    await expect(purchaseButton(alice, "Яблоки")).toHaveCount(0, { timeout: 10_000 });
    await expect(alice.getByText("Куплено и отменено (1)")).toBeVisible();

    await alice.context().close();
    await bob.context().close();
  });

  test("a retried purchase does not create a duplicate", async ({ page, baseURL }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    const familyId = await familyIdOf(page.request);
    const headers = originHeaders(baseURL);

    const list = await (
      await page.request.post(`/api/v1/families/${familyId}/shopping-lists`, {
        headers,
        data: { title: "API" },
      })
    ).json();
    const item = await (
      await page.request.post(`/api/v1/shopping-lists/${list.data.id}/items`, {
        headers,
        data: { name: "Сыр" },
      })
    ).json();

    const purchase = () =>
      page.request.post(`/api/v1/shopping-items/${item.data.id}/purchase`, {
        headers: { ...headers, "Idempotency-Key": "e2e-purchase-key-0001" },
      });
    const first = await purchase();
    const retry = await purchase();
    expect(first.status()).toBe(200);
    expect(retry.status()).toBe(200);
    expect((await retry.json()).meta.alreadyPurchased).toBe(true);

    const history = await (await page.request.get(`/api/v1/families/${familyId}/purchases`)).json();
    expect(history.data).toHaveLength(1);

    // Without a key the purchase is refused.
    const noKey = await page.request.post(`/api/v1/shopping-items/${item.data.id}/purchase`, {
      headers,
    });
    expect(noKey.status()).toBe(400);
  });

  test("an archived list cannot be edited until it is restored", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await createList(page, "Дача");
    await addItem(page, "Уголь");

    await page.getByRole("button", { name: ru.Shopping.list.actions }).click();
    await page.getByRole("button", { name: ru.Shopping.list.archive }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: ru.Shopping.list.archive })
      .click();

    await expect(page.getByText(ru.Shopping.list.archivedBanner)).toBeVisible();
    await expect(page.getByLabel(ru.Shopping.add.nameLabel)).toHaveCount(0);
    await expect(purchaseButton(page, "Уголь")).toBeDisabled();

    await page.getByRole("button", { name: ru.Shopping.list.restoreList }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ru.Shopping.list.restoreList })
      .click();
    await expect(page.getByText(ru.Shopping.list.archivedBanner)).toHaveCount(0);
    await expect(page.getByLabel(ru.Shopping.add.nameLabel)).toBeVisible();
  });

  test("templates and the catalog work end to end", async ({ page }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));

    await page.goto("/shopping/catalog");
    await page.getByLabel(ru.Shopping.catalog.newCategoryLabel).fill("Молочное");
    await page.getByRole("button", { name: ru.Shopping.catalog.add }).first().click();
    await expect(page.locator("li").getByText("Молочное", { exact: true })).toBeVisible();
    await page.getByLabel(ru.Shopping.catalog.newProductLabel).fill("Кефир");
    await page.getByRole("button", { name: ru.Shopping.catalog.add }).nth(1).click();
    await expect(page.locator("li").getByText("Кефир", { exact: true })).toBeVisible();

    await createList(page, "Неделя");
    await page.getByLabel(ru.Shopping.add.nameLabel).fill("Кеф");
    await page.getByRole("button", { name: /Кефир/ }).click();
    await page.getByRole("button", { name: ru.Shopping.add.submit, exact: true }).click();
    await expect(itemButton(page, "Кефир")).toBeVisible();

    await page.getByRole("button", { name: ru.Shopping.list.actions }).click();
    await page.getByRole("button", { name: ru.Shopping.list.saveAsTemplate }).click();
    await page.getByLabel(ru.Shopping.list.templateNameLabel).fill("Каждую неделю");
    await page.getByRole("button", { name: ru.Common.save }).click();
    await expect(page.getByText("Шаблон «Каждую неделю» сохранён.")).toBeVisible();

    await createList(page, "Следующая неделя");
    await page.getByRole("button", { name: ru.Shopping.list.actions }).click();
    await page.getByRole("button", { name: ru.Shopping.list.applyTemplate }).click();
    await page.getByRole("button", { name: /Каждую неделю/ }).click();
    await expect(itemButton(page, "Кефир")).toBeVisible();
  });

  test("another family's list is not reachable", async ({ browser }, testInfo) => {
    const alice = await (await browser.newContext()).newPage();
    await devLogin(alice, uniqueName(testInfo, "Алиса"));
    await createFamilyViaUi(alice, uniqueName(testInfo, "Семья"));
    const listUrl = await createList(alice, "Секретный список");

    const mallory = await (await browser.newContext()).newPage();
    await devLogin(mallory, uniqueName(testInfo, "Мэллори"));
    await createFamilyViaUi(mallory, uniqueName(testInfo, "Чужая"));
    await mallory.goto(listUrl);
    await expect(mallory.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
    await expect(mallory.getByText("Секретный список")).toHaveCount(0);

    const listId = new URL(listUrl).pathname.split("/").at(-1);
    const api = await mallory.request.get(`/api/v1/shopping-lists/${listId}`);
    expect(api.status()).toBe(404);

    await alice.context().close();
    await mallory.context().close();
  });
});
