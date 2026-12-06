import { expect, test, type Page } from "@playwright/test";

import ru from "../../messages/ru.json";

import {
  addShoppingItem,
  createFamilyViaUi,
  createShoppingList,
  devLogin,
  familyIdOf,
  originHeaders,
  uniqueName,
} from "./helpers";

async function signUp(page: Page, testInfo: Parameters<typeof uniqueName>[0]) {
  await devLogin(page, uniqueName(testInfo, "Анна"));
  await createFamilyViaUi(page, uniqueName(testInfo, "Семья"));
}

async function stockIn(page: Page, name: string, quantity: string, unit: string, expires?: string) {
  await page.getByRole("button", { name: ru.Inventory.addStock }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(ru.Inventory.stockIn.productLabel).fill(name);
  await dialog.getByLabel(ru.Inventory.stockIn.quantityLabel).fill(quantity);
  await dialog.getByLabel(ru.Inventory.stockIn.unitLabel).selectOption({ label: unit });
  if (expires) await dialog.getByLabel(ru.Inventory.stockIn.expiresLabel).fill(expires);
  await dialog.getByRole("button", { name: ru.Inventory.stockIn.submit }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test.describe("Inventory", () => {
  test("lots are consumed FIFO and negative stock is refused", async ({ page }, testInfo) => {
    await signUp(page, testInfo);
    await page.goto("/inventory");
    await stockIn(page, "Гречка", "1", "кг", "2030-01-01");

    // A second lot with a later date.
    await page.getByRole("button", { name: ru.Inventory.product.addLot }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(ru.Inventory.stockIn.quantityLabel).fill("2");
    await dialog.getByLabel(ru.Inventory.stockIn.expiresLabel).fill("2031-01-01");
    await dialog.getByRole("button", { name: ru.Inventory.stockIn.submit }).click();
    await expect(page.getByText("3 кг").first()).toBeVisible();

    // Consume 1,5 kg: the first lot is emptied, 0,5 kg taken from the second.
    await page.getByRole("button", { name: ru.Inventory.product.consume }).first().click();
    await page.getByRole("dialog").getByLabel(ru.Inventory.consume.quantityLabel).fill("1,5");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ru.Inventory.consume.submit })
      .click();
    await expect(page.getByText(`${ru.Inventory.product.lotsTitle} (1)`)).toBeVisible();
    await expect(page.getByText("1,5 кг").first()).toBeVisible();

    // More than available: clear error, nothing changes.
    await page.getByRole("button", { name: ru.Inventory.product.consume }).first().click();
    await page.getByRole("dialog").getByLabel(ru.Inventory.consume.quantityLabel).fill("5");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ru.Inventory.consume.submit })
      .click();
    await expect(
      page.getByRole("dialog").getByText(/Недостаточно запаса: доступно 1,5 кг/),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText(`${ru.Inventory.product.lotsTitle} (1)`)).toBeVisible();
  });

  test("low stock offers adding the product to shopping", async ({ page }, testInfo) => {
    await signUp(page, testInfo);
    await createShoppingList(page, "Продукты");

    await page.goto("/inventory");
    await stockIn(page, "Кофе", "1", "уп");
    await page.getByRole("textbox", { name: ru.Inventory.product.minimumTitle }).fill("2");
    await page.getByRole("button", { name: ru.Common.save }).click();
    await expect(page.getByText(ru.Inventory.lowStock).first()).toBeVisible();

    await page.getByRole("button", { name: ru.Inventory.toShopping }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ru.Inventory.toShoppingSheet.submit })
      .click();
    await expect(page.getByText("«Кофе» добавлено в список «Продукты».")).toBeVisible();

    // «Покупки» opens straight on the list.
    await page.goto("/shopping");
    await expect(page.getByRole("button", { name: "Изменить «Кофе»" })).toBeVisible();
  });

  test("a purchase can be added to inventory once", async ({ page }, testInfo) => {
    await signUp(page, testInfo);
    await createShoppingList(page, "Магазин");
    await addShoppingItem(page, "Сметана");
    await page.getByRole("button", { name: "Отметить «Сметана» купленным" }).click();

    // The bought item waits in the basket, where it can go to inventory.
    await page.getByRole("button", { name: "Добавить «Сметана» в запасы" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: ru.Inventory.stockIn.submit })
      .click();
    await expect(page.getByText(ru.Shopping.list.inInventory)).toBeVisible();
    await expect(page.getByRole("button", { name: "Добавить «Сметана» в запасы" })).toHaveCount(0);

    await page.goto("/inventory");
    await expect(page.getByRole("link", { name: /Сметана/ })).toBeVisible();
  });

  test("a retried consumption is applied once", async ({ page, baseURL }, testInfo) => {
    await signUp(page, testInfo);
    const familyId = await familyIdOf(page.request);
    const headers = originHeaders(baseURL);

    const created = await page.request.post(`/api/v1/families/${familyId}/inventory/stock-in`, {
      headers: { ...headers, "Idempotency-Key": "e2e-stock-in-0001" },
      data: { productName: "Рис", quantity: "3", unit: "kg" },
    });
    expect(created.status()).toBe(201);
    const { productId } = (await created.json()).data;

    const consume = () =>
      page.request.post(`/api/v1/inventory/products/${productId}/consume`, {
        headers: { ...headers, "Idempotency-Key": "e2e-consume-0001" },
        data: { quantity: "1" },
      });
    expect((await consume()).status()).toBe(200);
    expect((await (await consume()).json()).data.replayed).toBe(true);

    const stock = await (await page.request.get(`/api/v1/inventory/products/${productId}`)).json();
    expect(stock.data.balance).toBe("2");
  });

  test("expiring products are listed and shown on the dashboard", async ({ page }, testInfo) => {
    await signUp(page, testInfo);
    await page.goto("/inventory");
    await stockIn(page, "Йогурт", "4", "шт", "2000-01-01");

    await page.goto("/inventory/expiring");
    await expect(
      page.getByRole("heading", { name: `${ru.Inventory.expiring.expiredTitle} (1)` }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Йогурт/ })).toBeVisible();

    await page.goto("/");
    await expect(page.getByRole("link", { name: "1 истекает" })).toBeVisible();
  });

  test("another family's product is not reachable", async ({ browser }, testInfo) => {
    const alice = await (await browser.newContext()).newPage();
    await signUp(alice, testInfo);
    await alice.goto("/inventory");
    await stockIn(alice, "Секретный сыр", "1", "шт");
    const productUrl = alice.url();

    const mallory = await (await browser.newContext()).newPage();
    await devLogin(mallory, uniqueName(testInfo, "Мэллори"));
    await createFamilyViaUi(mallory, uniqueName(testInfo, "Чужая"));
    await mallory.goto(productUrl);
    await expect(mallory.getByRole("heading", { name: ru.NotFound.title })).toBeVisible();
    const productId = new URL(productUrl).pathname.split("/").at(-1);
    const api = await mallory.request.get(`/api/v1/inventory/products/${productId}`);
    expect(api.status()).toBe(404);

    await alice.context().close();
    await mallory.context().close();
  });
});

test.describe("Barcode scanner prerequisites", () => {
  test("security headers allow WebAssembly and the camera for this site only", async ({
    request,
  }) => {
    const response = await request.get("/login");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/'unsafe-eval'/);
    const permissions = response.headers()["permissions-policy"] ?? "";
    expect(permissions).toContain("camera=(self)");
    expect(permissions).toContain("microphone=()");

    // The recognition engine is served from our own origin.
    const wasm = await request.get("/vendor/zxing/zxing_reader.wasm");
    expect(wasm.status()).toBe(200);
    expect(wasm.headers()["content-type"]).toContain("application/wasm");
  });
});

test.describe("Barcode scanner", () => {
  const CODE = "4601234567890";
  const s = ru.Inventory.stockIn;
  const sc = ru.Inventory.scanner;

  // The test browser has no camera: the digits are typed into the scanner.
  async function scan(page: Page, code: string) {
    const scanner = page.getByRole("dialog", { name: sc.title });
    await expect(scanner).toBeVisible();
    await scanner.getByLabel(sc.manualLabel).fill(code);
    await scanner.getByRole("button", { name: sc.manualSubmit }).click();
    return scanner;
  }

  test("a scanned code is remembered and a price becomes an expense", async ({
    page,
    baseURL,
  }, testInfo) => {
    await signUp(page, testInfo);
    const familyId = await familyIdOf(page.request);
    const category = await page.request.post(`/api/v1/families/${familyId}/expense-categories`, {
      data: { name: "Продукты" },
      headers: originHeaders(baseURL),
    });
    expect(category.ok()).toBe(true);

    await page.goto("/inventory");
    await page.getByRole("button", { name: ru.Inventory.addStock }).click();
    const dialog = page.getByRole("dialog", { name: s.title });
    await dialog.getByRole("button", { name: s.scan }).click();

    // Letters are refused with a clear message.
    const scanner = await scan(page, "46012A");
    await expect(scanner.getByText(sc.manualInvalid)).toBeVisible();
    await scan(page, CODE);
    await expect(scanner).toBeHidden();
    await expect(dialog.getByText(s.barcodeNew)).toBeVisible();
    await expect(dialog.getByText(s.barcode.replace("{code}", CODE))).toBeVisible();

    await dialog.getByLabel(s.productLabel).fill("Молоко");
    await dialog.getByLabel(s.quantityLabel).fill("2");
    await dialog.getByLabel(s.unitLabel).selectOption({ label: "шт" });
    await dialog.getByLabel(s.priceLabel).fill("189,90");
    await expect(dialog.getByLabel(s.categoryLabel).locator("option:checked")).toHaveText(
      "Продукты",
    );
    await expect(dialog.getByText(s.priceHint)).toBeVisible();
    await dialog.getByRole("button", { name: s.submit }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Молоко" })).toBeVisible();

    await page.goto("/finance");
    await expect(page.getByText(/189,9/).first()).toBeVisible();

    // The same code fills the product next time.
    await page.goto("/inventory");
    await page.getByRole("button", { name: ru.Inventory.addStock }).click();
    await dialog.getByRole("button", { name: s.scan }).click();
    await scan(page, CODE);
    await expect(dialog.getByText(s.barcodeKnown)).toBeVisible();
    await expect(dialog.getByLabel(s.productLabel)).toHaveValue("Молоко");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Scanning from the search opens the product.
    await page.getByRole("button", { name: ru.Inventory.scanSearch }).click();
    await scan(page, CODE);
    await expect(page.getByRole("heading", { level: 1, name: "Молоко" })).toBeVisible();
  });
});
