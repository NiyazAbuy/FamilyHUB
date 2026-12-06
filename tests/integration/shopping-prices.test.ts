import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { todayIn } from "@/lib/inventory";
import { expenseCategories, expenses } from "@/server/db/schema";
import { createFamily } from "@/server/services/families.service";
import { addCategory } from "@/server/services/finance.service";
import { stockIn, stockInSchema } from "@/server/services/inventory.service";
import {
  getUnrecordedPurchases,
  purchasePriceSchema,
  recordPurchase as recordPurchaseRaw,
  recordPurchaseSchema,
  setPurchasePrice as setPurchasePriceRaw,
} from "@/server/services/purchases.service";
import {
  addShoppingItem,
  changeShoppingItem,
  createShoppingList,
  getItemSuggestions,
  getShoppingList,
  purchaseShoppingItem,
} from "@/server/services/shopping.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

// Inputs go through the same schemas as the API routes.
const setPurchasePrice = (
  database: typeof db,
  userId: string,
  itemId: string,
  input: { price: string | null },
) => setPurchasePriceRaw(database, userId, itemId, purchasePriceSchema.parse(input));
const recordPurchase = (
  database: typeof db,
  userId: string,
  listId: string,
  input: { total: string; categoryId?: string | null },
  operationKey: string,
) => recordPurchaseRaw(database, userId, listId, recordPurchaseSchema.parse(input), operationKey);

let counter = 0;
const key = () => `price-key-${Date.now()}-${++counter}`;

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
  const add = async (name: string, quantity = "1", unit: "pcs" | "l" | null = null) =>
    (await addShoppingItem(db, anna.id, list.id, { name, quantity, unit, note: null }, null)).item;
  const buy = async (itemId: string, price?: string) => {
    await purchaseShoppingItem(db, anna.id, itemId, key());
    if (price) await setPurchasePrice(db, anna.id, itemId, { price });
  };
  return { anna, family, list, add, buy };
}

describe("price memory", () => {
  it("estimates items from the last price paid for the same name", async () => {
    const { anna, list, add, buy } = await setup();
    const milk = await add("Молоко", "2", "pcs");
    await buy(milk.id, "180");

    const again = await add("молоко", "3", "pcs");
    await add("Хлеб");
    const detail = await getShoppingList(db, anna.id, list.id);
    const byId = new Map(detail.items.map((item) => [item.id, item]));
    expect(byId.get(again.id)?.estimate).toBe("270");
    expect(detail.items.find((item) => item.name === "Хлеб")?.estimate).toBeNull();
    expect(byId.get(milk.id)).toMatchObject({ price: "180", recorded: false });
  });

  it("offers the last unit price with suggestions", async () => {
    const { anna, family, add, buy } = await setup();
    const kefir = await add("Кефир", "2", "pcs");
    await buy(kefir.id, "199,90");

    const [suggestion] = await getItemSuggestions(db, anna.id, family.id, "кеф");
    expect(suggestion?.lastPrice).toEqual({ unitPrice: "99.95", unit: "pcs" });
  });

  it("moves the price to what was actually bought when the name changes", async () => {
    const { anna, list, add, buy } = await setup();
    const milk = await add("Молоко Простоквашино");
    await buy(milk.id, "95");
    const detail = await getShoppingList(db, anna.id, list.id);
    const bought = detail.items.find((item) => item.id === milk.id)!;
    await changeShoppingItem(db, anna.id, milk.id, {
      version: bought.version,
      name: "Молоко Домик в деревне",
    });

    const planned = await add("Молоко Простоквашино");
    const other = await add("Молоко Домик в деревне");
    const after = await getShoppingList(db, anna.id, list.id);
    expect(after.items.find((item) => item.id === planned.id)?.estimate).toBeNull();
    expect(after.items.find((item) => item.id === other.id)?.estimate).toBe("95");
  });
});

describe("«Записать покупку»", () => {
  it("records one expense in «Продукты», created when missing, and links the purchases", async () => {
    const { anna, family, list, add, buy } = await setup();
    const bread = await add("Хлеб");
    const milk = await add("Молоко");
    await add("Соль");
    await buy(bread.id, "60");
    await buy(milk.id);

    const pending = await getUnrecordedPurchases(db, anna.id, list.id);
    expect(pending).toMatchObject({ sum: "60", priced: 1 });
    expect(pending.items.map((item) => item.name).sort()).toEqual(["Молоко", "Хлеб"]);

    const operation = key();
    const first = await recordPurchase(db, anna.id, list.id, { total: "1 240,50" }, operation);
    const again = await recordPurchase(db, anna.id, list.id, { total: "1 240,50" }, operation);
    expect(again.expenseId).toBe(first.expenseId);

    const rows = await db.select().from(expenses).where(eq(expenses.familyId, family.id));
    expect(rows).toHaveLength(1);
    const [category] = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.familyId, family.id));
    expect(category?.name).toBe("Продукты");
    expect(rows[0]).toMatchObject({
      amount: "1240.50",
      categoryId: category!.id,
      paidBy: anna.id,
      expenseDate: todayIn("Europe/Moscow"),
      comment: "Продукты",
    });

    expect((await getUnrecordedPurchases(db, anna.id, list.id)).items).toEqual([]);
    const detail = await getShoppingList(db, anna.id, list.id);
    expect(detail.items.find((item) => item.id === bread.id)?.recorded).toBe(true);
    await expectAppError(
      recordPurchase(db, anna.id, list.id, { total: "10" }, key()),
      "UNPROCESSABLE",
      "NOTHING_TO_RECORD",
    );
    await expectAppError(
      setPurchasePrice(db, anna.id, bread.id, { price: "70" }),
      "UNPROCESSABLE",
      "ALREADY_RECORDED",
    );
  });

  it("uses the chosen category or none", async () => {
    const { anna, family, list, add, buy } = await setup();
    const household = await addCategory(db, anna.id, family.id, { name: "Дом" });
    const soap = await add("Мыло");
    await buy(soap.id, "120");
    await recordPurchase(db, anna.id, list.id, { total: "120", categoryId: household.id }, key());
    const [row] = await db.select().from(expenses).where(eq(expenses.familyId, family.id));
    expect(row?.categoryId).toBe(household.id);
  });

  it("keeps other families out", async () => {
    const { list, add, buy } = await setup();
    const bread = await add("Хлеб");
    await buy(bread.id, "60");
    const outsider = await createTestUser(db, "outsider");
    await expectAppError(getUnrecordedPurchases(db, outsider.id, list.id), "NOT_FOUND");
    await expectAppError(
      recordPurchase(db, outsider.id, list.id, { total: "1" }, key()),
      "NOT_FOUND",
    );
    await expectAppError(setPurchasePrice(db, outsider.id, bread.id, { price: "1" }), "NOT_FOUND");
  });

  it("refuses a price for an item that is not bought", async () => {
    const { anna, add } = await setup();
    const bread = await add("Хлеб");
    await expectAppError(
      setPurchasePrice(db, anna.id, bread.id, { price: "60" }),
      "UNPROCESSABLE",
      "NOT_PURCHASED",
    );
  });
});

describe("stock-in price category", () => {
  it("goes to «Продукты» by default, created when missing", async () => {
    const { anna, family } = await setup();
    await stockIn(
      db,
      anna.id,
      family.id,
      stockInSchema.parse({ productName: "Гречка", quantity: "1", price: "89" }),
      key(),
    );
    const [row] = await db.select().from(expenses).where(eq(expenses.familyId, family.id));
    const [category] = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.familyId, family.id));
    expect(category?.name).toBe("Продукты");
    expect(row?.categoryId).toBe(category!.id);
  });
});
