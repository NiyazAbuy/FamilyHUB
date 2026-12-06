import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { todayIn } from "@/lib/inventory";
import { expenses, inventoryLots } from "@/server/db/schema";
import {
  lookupOpenFoodFacts,
  resetOpenFoodFactsCache,
} from "@/server/integrations/open-food-facts";
import { lookupBarcode } from "@/server/services/barcodes.service";
import { createFamily } from "@/server/services/families.service";
import { addCategory } from "@/server/services/finance.service";
import { stockIn, stockInSchema } from "@/server/services/inventory.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

let counter = 0;
const key = () => `barcode-key-${Date.now()}-${++counter}`;
const CODE = "4601234567890";

function offAnswer(body: unknown) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status: 200 }),
  ) as unknown as typeof fetch;
}

const noNetwork = vi.fn(async () => {
  throw new Error("network must not be used");
}) as unknown as typeof fetch;

async function expectAppError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  return { anna, family };
}

beforeEach(() => resetOpenFoodFactsCache());

describe("barcode lookup", () => {
  it("finds a product by a code remembered at stock-in, without the internet", async () => {
    const { anna, family } = await setup();
    const { productId } = await stockIn(
      db,
      anna.id,
      family.id,
      stockInSchema.parse({ productName: "Молоко", quantity: "2", unit: "pcs", barcode: CODE }),
      key(),
    );

    const found = await lookupBarcode(db, anna.id, family.id, CODE, { fetch: noNetwork });
    expect(found).toEqual({
      code: CODE,
      product: { id: productId, name: "Молоко", unit: "pcs" },
      suggestion: null,
    });
    expect(noNetwork).not.toHaveBeenCalled();
  });

  it("moves a code to the product it was saved with last", async () => {
    const { anna, family } = await setup();
    const input = (productName: string) =>
      stockInSchema.parse({ productName, quantity: "1", barcode: CODE });
    await stockIn(db, anna.id, family.id, input("Молоко Простоквашино 930 мл"), key());
    const { productId } = await stockIn(db, anna.id, family.id, input("Молоко"), key());

    const found = await lookupBarcode(db, anna.id, family.id, CODE, { fetch: noNetwork });
    expect(found.product?.id).toBe(productId);
  });

  it("suggests a name from Open Food Facts for an unknown code", async () => {
    const { anna, family } = await setup();
    const fetch = offAnswer({
      status: 1,
      product: { product_name_ru: "Кефир 1%", brands: "Домик в деревне" },
    });

    const found = await lookupBarcode(db, anna.id, family.id, CODE, { fetch });
    expect(found).toEqual({ code: CODE, product: null, suggestion: "Кефир 1% Домик в деревне" });
    expect(fetch).toHaveBeenCalledWith(
      `https://world.openfoodfacts.org/api/v2/product/${CODE}.json?fields=product_name,product_name_ru,brands,quantity`,
      expect.objectContaining({ headers: { "User-Agent": "FamilyHub/1.0 (self-hosted)" } }),
    );
  });

  it("gives up on a silent Open Food Facts and remembers its answers", async () => {
    const hanging = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    ) as unknown as typeof fetch;
    expect(await lookupOpenFoodFacts(CODE, { fetch: hanging, timeoutMs: 50 })).toBeNull();

    const answer = offAnswer({ status: 1, product: { product_name: "Хлеб" } });
    expect(await lookupOpenFoodFacts("46012345", { fetch: answer })).toBe("Хлеб");
    expect(await lookupOpenFoodFacts("46012345", { fetch: answer })).toBe("Хлеб");
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("does not ask Open Food Facts when it is turned off", async () => {
    const { anna, family } = await setup();
    const found = await lookupBarcode(db, anna.id, family.id, CODE, {
      fetch: noNetwork,
      enabled: false,
    });
    expect(found).toEqual({ code: CODE, product: null, suggestion: null });
    expect(noNetwork).not.toHaveBeenCalled();
  });

  it("keeps a family's codes from other families", async () => {
    const { anna, family } = await setup();
    await stockIn(
      db,
      anna.id,
      family.id,
      stockInSchema.parse({ productName: "Молоко", quantity: "1", barcode: CODE }),
      key(),
    );
    const outsider = await createTestUser(db, "outsider");
    const other = await createFamily(db, outsider.id, {
      name: "Чужие",
      timezone: "Europe/Moscow",
      defaultCurrency: "RUB",
    });

    await expectAppError(
      lookupBarcode(db, outsider.id, family.id, CODE, { fetch: noNetwork }),
      "NOT_FOUND",
    );
    const own = await lookupBarcode(db, outsider.id, other.id, CODE, {
      fetch: noNetwork,
      enabled: false,
    });
    expect(own.product).toBeNull();
  });
});

describe("stock-in with a price", () => {
  it("records the price as one expense, also when the request is repeated", async () => {
    const { anna, family } = await setup();
    const category = await addCategory(db, anna.id, family.id, { name: "Продукты" });
    const input = stockInSchema.parse({
      productName: "Молоко",
      quantity: "2",
      price: "189,90",
      expenseCategoryId: category.id,
    });
    const operationKey = key();

    const first = await stockIn(db, anna.id, family.id, input, operationKey);
    const again = await stockIn(db, anna.id, family.id, input, operationKey);

    expect(again.replayed).toBe(true);
    const rows = await db.select().from(expenses).where(eq(expenses.familyId, family.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: first.expenseId,
      amount: "189.90",
      categoryId: category.id,
      paidBy: anna.id,
      comment: "Молоко",
      expenseDate: todayIn("Europe/Moscow"),
      currency: "RUB",
    });
    expect(
      await db.select().from(inventoryLots).where(eq(inventoryLots.familyId, family.id)),
    ).toHaveLength(1);
  });

  it("records no expense without a price", async () => {
    const { anna, family } = await setup();
    const result = await stockIn(
      db,
      anna.id,
      family.id,
      stockInSchema.parse({ productName: "Соль", quantity: "1" }),
      key(),
    );
    expect(result.expenseId).toBeUndefined();
    expect(await db.select().from(expenses).where(eq(expenses.familyId, family.id))).toHaveLength(
      0,
    );
  });
});
