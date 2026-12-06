import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  createFamilyViaUi,
  createInvitationLink,
  devLogin,
  familyIdOf,
  addShoppingItem,
  createShoppingList,
  originHeaders,
  uniqueName,
} from "./helpers";

async function createList(page: Page, title: string) {
  await createShoppingList(page, title);
  await expect(page).toHaveURL(/\/shopping\/[0-9a-f-]{36}$/);
  return page.url();
}

// «Молоко 2» is parsed into the name «Молоко» and the quantity 2.
async function addItem(page: Page, name: string, quantity?: string) {
  await addShoppingItem(page, quantity ? `${name} ${quantity}` : name);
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
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Продукты\s*2$/);

    await purchaseButton(page, "Молоко").click();
    await expect(purchaseButton(page, "Молоко")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Продукты\s*1$/);

    // Bought items wait in the basket until the purchase is recorded.
    await expect(page.getByRole("heading", { name: "В корзине · 1" })).toBeVisible();
    await page.getByRole("button", { name: "Вернуть «Молоко» в список" }).click();
    await expect(purchaseButton(page, "Молоко")).toBeVisible();

    // A duplicate name offers to increase the quantity instead.
    await page.getByLabel(ru.Shopping.add.nameLabel).fill("молоко");
    await page.getByRole("button", { name: ru.Shopping.add.submitLabel, exact: true }).click();
    await page.getByRole("button", { name: ru.Shopping.add.increase }).click();
    await expect(itemButton(page, "Молоко")).toContainText("3");
  });

  test("several items in one line, and the shortcut from the home screen", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await createList(page, "Продукты");
    await addItem(page, "Хлеб");

    // «хлеб» is already there; the rest is added with quantities.
    await page.getByLabel(ru.Shopping.add.nameLabel).fill("мука 1,5 кг, хлеб; яйца 10");
    await expect(page.getByRole("list", { name: ru.Shopping.add.preview })).toContainText("мука");
    await page.getByRole("button", { name: ru.Shopping.add.submitLabel, exact: true }).click();
    await expect(page.getByText("Добавлено 2 позиции. Уже в списке: Хлеб.")).toBeVisible();
    await expect(itemButton(page, "Мука")).toContainText("1,5 кг");
    await expect(itemButton(page, "Яйца")).toContainText("10");

    // The PWA shortcut «Добавить покупку» opens the add sheet.
    await page.goto("/shopping?add=item");
    const sheet = page.getByRole("dialog", { name: ru.QuickAdd.title });
    await expect(sheet.getByRole("radio", { name: ru.QuickAdd.kinds.item })).toBeChecked();
    await expect(page).toHaveURL(/\/shopping$/);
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
    await expect(bob.getByRole("heading", { level: 1, name: /Общий список/ })).toBeVisible();

    // Alice adds; Bob sees it without reloading.
    await addItem(alice, "Яблоки");
    await expect(itemButton(bob, "Яблоки")).toBeVisible({ timeout: 10_000 });

    // Bob buys; Alice sees it move to the purchased section.
    await purchaseButton(bob, "Яблоки").click();
    await expect(purchaseButton(alice, "Яблоки")).toHaveCount(0, { timeout: 10_000 });
    await expect(alice.getByRole("heading", { name: "В корзине · 1" })).toBeVisible();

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
    await page
      .getByRole("main")
      .getByRole("button", { name: ru.Shopping.catalog.add })
      .first()
      .click();
    await expect(page.locator("li").getByText("Молочное", { exact: true })).toBeVisible();
    await page.getByLabel(ru.Shopping.catalog.newProductLabel).fill("Кефир");
    await page
      .getByRole("main")
      .getByRole("button", { name: ru.Shopping.catalog.add })
      .nth(1)
      .click();
    await expect(page.locator("li").getByText("Кефир", { exact: true })).toBeVisible();

    await createList(page, "Неделя");
    await page.getByLabel(ru.Shopping.add.nameLabel).fill("Кеф");
    await page.getByRole("button", { name: /Кефир/ }).click();
    await page.getByRole("button", { name: ru.Shopping.add.submitLabel, exact: true }).click();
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

test.describe("Prices in shopping", () => {
  const l = ru.Shopping.list;
  const r = ru.Shopping.record;

  test("a bought item's price is remembered and the purchase is recorded once", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await createList(page, "Продукты");
    await addItem(page, "Молоко");
    await addItem(page, "Хлеб");

    await purchaseButton(page, "Молоко").click();
    await purchaseButton(page, "Хлеб").click();
    await expect(
      page.getByRole("heading", { name: l.cartTitle.replace("{count}", "2") }),
    ).toBeVisible();
    const milkPrice = page.getByLabel(l.priceLabel.replace("{name}", "Молоко"));
    await milkPrice.fill("90");
    await milkPrice.press("Enter");

    await page.getByRole("button", { name: l.recordButton }).click();
    const sheet = page.getByRole("dialog", { name: r.title });
    await expect(sheet.getByText(/Сумма по товарам: 90/)).toBeVisible();
    await expect(sheet.getByLabel(r.totalLabel)).toHaveValue("90");
    await expect(sheet.getByLabel(r.categoryLabel).locator("option:checked")).toHaveText(
      r.groceries,
    );
    await sheet.getByLabel(r.totalLabel).fill("150");
    await sheet.getByRole("button", { name: r.submit }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText(/Покупка записана в расходы: 150/)).toBeVisible();
    await expect(page.getByRole("button", { name: l.recordButton })).toHaveCount(0);

    // The same item next time shows the remembered price.
    await addItem(page, "Молоко", "2");
    await expect(page.getByText(/Примерно 180/)).toBeVisible();

    await page.goto("/finance");
    await expect(page.getByText(/150/).first()).toBeVisible();
  });
});

test.describe("Shopping in the store", () => {
  const l = ru.Shopping.list;

  test("undo after buying, selecting several items, deleting with undo", async ({
    page,
  }, testInfo) => {
    await devLogin(page, uniqueName(testInfo, "Анна"));
    await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
    await createList(page, "Продукты");
    for (const name of ["Молоко", "Хлеб", "Сыр", "Яйца"]) await addItem(page, name);

    // A wrong «Куплено» is undone from the toast.
    await purchaseButton(page, "Молоко").click();
    await expect(page.getByText("«Молоко» куплено")).toBeVisible();
    await page.getByRole("button", { name: ru.Common.undo }).click();
    await expect(purchaseButton(page, "Молоко")).toBeVisible();

    // Right click (long press on a phone) selects; several are bought at once.
    await itemButton(page, "Хлеб").click({ button: "right" });
    await page.getByRole("button", { name: "Выбрать «Сыр»" }).click();
    await expect(page.getByRole("toolbar", { name: "Выбрано: 2" })).toBeVisible();
    await page.getByRole("toolbar").getByRole("button", { name: l.selectBuy }).click();
    await expect(page.getByRole("heading", { name: "В корзине · 2" })).toBeVisible();

    // Deleting asks nothing and can be undone.
    await itemButton(page, "Яйца").click({ button: "right" });
    await page.getByRole("toolbar").getByRole("button", { name: ru.Common.delete }).click();
    await expect(itemButton(page, "Яйца")).toHaveCount(0);
    await page.getByRole("button", { name: ru.Common.undo }).click();
    await expect(itemButton(page, "Яйца")).toBeVisible();

    await itemButton(page, "Яйца").click({ button: "right" });
    await page.getByRole("toolbar").getByRole("button", { name: ru.Common.delete }).click();
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "DELETE" && r.ok()),
      page.getByRole("button", { name: ru.Common.close }).last().click(),
    ]);
    await page.reload();
    await expect(purchaseButton(page, "Молоко")).toBeVisible();
    await expect(itemButton(page, "Яйца")).toHaveCount(0);
  });
});
