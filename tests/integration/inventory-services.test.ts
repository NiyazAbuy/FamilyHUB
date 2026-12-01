import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { inventoryLots, inventoryMovements, inventoryOperations } from "@/server/db/schema";
import { createProduct } from "@/server/services/catalog.service";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  adjustLot,
  changeLot,
  consumeStock,
  getExpiringLots,
  getProductStock,
  getStock,
  setMinimumStock,
  stockIn,
  writeOffLot,
} from "@/server/services/inventory.service";
import {
  addShoppingItem,
  createShoppingList,
  getShoppingList,
  purchaseShoppingItem,
  restoreShoppingItem,
} from "@/server/services/shopping.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db, appClient } = setupTestDatabase();

const defaults = { timezone: "Europe/Moscow", defaultCurrency: "RUB" };
let keyCounter = 0;
const key = () => `inv-key-${Date.now()}-${++keyCounter}`;

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
  return error as AppError;
}

async function setup() {
  const user = await createTestUser(db, "anna");
  const family = await createFamily(db, user.id, { name: "Семья", ...defaults });
  const milk = await createProduct(db, user.id, family.id, { name: "Молоко", defaultUnit: "l" });
  return { user, family, milk };
}

// Ledger invariant: every lot's balance equals the sum of its movements.
async function expectLedgerMatchesBalances(productId: string) {
  const rows = await db
    .select({
      lotId: inventoryLots.id,
      remaining: inventoryLots.quantityRemaining,
      ledger: sql<string>`coalesce(sum(${inventoryMovements.quantityDelta}), 0)`,
    })
    .from(inventoryLots)
    .leftJoin(inventoryMovements, eq(inventoryMovements.lotId, inventoryLots.id))
    .where(eq(inventoryLots.productId, productId))
    .groupBy(inventoryLots.id);
  for (const row of rows) expect(Number(row.ledger)).toBe(Number(row.remaining));
}

describe("stock-in and FIFO consumption", () => {
  it("keeps separate lots and consumes the oldest first across lots", async () => {
    const { user, family, milk } = await setup();
    await stockIn(
      db,
      user.id,
      family.id,
      { productId: milk.id, quantity: "1", expiresOn: "2030-01-10" },
      key(),
    );
    await stockIn(
      db,
      user.id,
      family.id,
      { productId: milk.id, quantity: "2", expiresOn: "2030-02-10" },
      key(),
    );

    await consumeStock(db, user.id, milk.id, { quantity: "1.5" }, key());

    const stock = await getProductStock(db, user.id, milk.id);
    expect(stock.balance).toBe("1.5");
    expect(stock.unit).toBe("l");
    expect(stock.lots.map((lot) => [lot.quantityRemaining, lot.expiresOn])).toEqual([
      ["1.5", "2030-02-10"],
    ]);
    // One consumption, two movements against two lots, one operation.
    const operations = await db
      .select()
      .from(inventoryOperations)
      .where(eq(inventoryOperations.type, "CONSUME"));
    expect(operations).toHaveLength(1);
    expect(
      stock.movements
        .filter((m) => m.type === "OUT")
        .map((m) => m.quantityDelta)
        .sort(),
    ).toEqual(["-0.5", "-1"]);
    await expectLedgerMatchesBalances(milk.id);
  });

  it("consumes from a chosen lot", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "3" }, key());
    const [, newer] = (await getProductStock(db, user.id, milk.id)).lots;

    await consumeStock(db, user.id, milk.id, { quantity: "2", lotId: newer!.id }, key());
    const lots = (await getProductStock(db, user.id, milk.id)).lots;
    expect(lots.map((lot) => lot.quantityRemaining)).toEqual(["1", "1"]);
  });

  it("refuses to go negative and changes nothing", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());

    const error = await expectAppError(
      consumeStock(db, user.id, milk.id, { quantity: "2.001" }, key()),
      "UNPROCESSABLE",
      "INSUFFICIENT_STOCK",
    );
    expect(error.details?.[0]).toMatchObject({ available: "2" });
    expect((await getProductStock(db, user.id, milk.id)).balance).toBe("2");
    await expectLedgerMatchesBalances(milk.id);
  });

  it("applies a repeated request only once", async () => {
    const { user, family, milk } = await setup();
    const inKey = key();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "5" }, inKey);
    expect(
      await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "5" }, inKey),
    ).toMatchObject({ replayed: true });

    const outKey = key();
    await consumeStock(db, user.id, milk.id, { quantity: "2" }, outKey);
    expect(await consumeStock(db, user.id, milk.id, { quantity: "2" }, outKey)).toMatchObject({
      replayed: true,
    });
    expect((await getProductStock(db, user.id, milk.id)).balance).toBe("3");

    // The same key for a different action is rejected.
    await expectAppError(
      consumeStock(db, user.id, milk.id, { quantity: "1" }, inKey),
      "UNPROCESSABLE",
      "IDEMPOTENCY_KEY_REUSED",
    );
  });

  it("never oversells under concurrent consumption", async () => {
    const { user, family, milk } = await setup();
    const invite = await createFamilyInvitation(db, user.id, family.id, { expiresInHours: 72 });
    const bob = await createTestUser(db, "bob");
    await acceptFamilyInvitation(db, bob.id, invite.token);
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "3" }, key());

    const results = await Promise.allSettled([
      consumeStock(db, user.id, milk.id, { quantity: "2" }, key()),
      consumeStock(db, bob.id, milk.id, { quantity: "2" }, key()),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getProductStock(db, user.id, milk.id)).balance).toBe("1");
    await expectLedgerMatchesBalances(milk.id);
  });

  it("keeps one unit per product", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());
    await expectAppError(
      stockIn(db, user.id, family.id, { productId: milk.id, quantity: "500", unit: "ml" }, key()),
      "UNPROCESSABLE",
      "UNIT_MISMATCH",
    );
  });
});

describe("recount, write-off, and lot details", () => {
  it("records recounts and write-offs as movements", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "4" }, key());
    const [lot] = (await getProductStock(db, user.id, milk.id)).lots;

    await adjustLot(db, user.id, lot!.id, { actualQuantity: "3.5" }, key());
    expect((await getProductStock(db, user.id, milk.id)).balance).toBe("3.5");

    await writeOffLot(db, user.id, lot!.id, key());
    const stock = await getProductStock(db, user.id, milk.id);
    expect(stock.balance).toBe("0");
    expect(stock.movements.map((m) => m.type)).toEqual(["EXPIRED", "ADJUSTMENT", "IN"]);
    await expectAppError(
      writeOffLot(db, user.id, lot!.id, key()),
      "UNPROCESSABLE",
      "NOTHING_TO_WRITE_OFF",
    );
    await expectLedgerMatchesBalances(milk.id);
  });

  it("changes the expiration date with a version check", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());
    const [lot] = (await getProductStock(db, user.id, milk.id)).lots;
    const updated = await changeLot(db, user.id, lot!.id, {
      version: lot!.version,
      expiresOn: "2030-05-01",
    });
    expect(updated.expiresOn).toBe("2030-05-01");
    await expectAppError(
      changeLot(db, user.id, lot!.id, { version: lot!.version, expiresOn: null }),
      "CONFLICT",
    );
  });

  it("does not let the application role rewrite the ledger", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "1" }, key());
    await expect(appClient`UPDATE inventory_movements SET quantity_delta = 100`).rejects.toThrow(
      /permission denied/,
    );
    await expect(appClient`DELETE FROM inventory_operations`).rejects.toThrow(/permission denied/);
  });
});

describe("overview, minimums, and expiration", () => {
  it("flags low stock and expiring lots in the family time zone", async () => {
    const { user, family, milk } = await setup();
    const today = (await getExpiringLots(db, user.id, family.id)).today;
    await stockIn(
      db,
      user.id,
      family.id,
      { productId: milk.id, quantity: "1", expiresOn: today },
      key(),
    );
    await stockIn(
      db,
      user.id,
      family.id,
      { productName: "Гречка", quantity: "2", unit: "kg", expiresOn: "2000-01-01" },
      key(),
    );
    await setMinimumStock(db, user.id, milk.id, { minimumQuantity: "2" });

    const stock = await getStock(db, user.id, family.id);
    expect(stock.map((s) => [s.name, s.balance, s.lowStock, s.expiry])).toEqual([
      ["Гречка", "2", false, "EXPIRED"],
      ["Молоко", "1", true, "SOON"],
    ]);
    expect((await getStock(db, user.id, family.id, "греч")).map((s) => s.name)).toEqual(["Гречка"]);
    const expiring = await getExpiringLots(db, user.id, family.id);
    expect(expiring.lots.map((lot) => [lot.name, lot.expiry])).toEqual([
      ["Гречка", "EXPIRED"],
      ["Молоко", "SOON"],
    ]);
  });
});

describe("purchases into inventory", () => {
  it("adds a free-text purchase once and creates its catalog product", async () => {
    const { user, family } = await setup();
    const list = await createShoppingList(db, user.id, family.id, { title: "Список" });
    const { item } = await addShoppingItem(
      db,
      user.id,
      list.id,
      { name: "Сметана", quantity: "2", unit: "pcs", note: null },
      null,
    );
    await purchaseShoppingItem(db, user.id, item.id, key());

    const result = await stockIn(
      db,
      user.id,
      family.id,
      { shoppingItemId: item.id, quantity: "2", expiresOn: "2030-01-01" },
      key(),
    );
    const stock = await getProductStock(db, user.id, result.productId);
    expect(stock).toMatchObject({ name: "Сметана", balance: "2", unit: "pcs" });

    const detail = await getShoppingList(db, user.id, list.id);
    expect(detail.items[0]).toMatchObject({ inInventory: true, productId: result.productId });

    await expectAppError(
      stockIn(db, user.id, family.id, { shoppingItemId: item.id, quantity: "2" }, key()),
      "UNPROCESSABLE",
      "ALREADY_IN_INVENTORY",
    );
    // Undoing the purchase would leave the stock behind, so it is refused.
    await expectAppError(
      restoreShoppingItem(db, user.id, item.id),
      "UNPROCESSABLE",
      "ALREADY_IN_INVENTORY",
    );
  });

  it("refuses an item that was not purchased", async () => {
    const { user, family } = await setup();
    const list = await createShoppingList(db, user.id, family.id, { title: "Список" });
    const { item } = await addShoppingItem(
      db,
      user.id,
      list.id,
      { name: "Чай", quantity: "1", note: null },
      null,
    );
    await expectAppError(
      stockIn(db, user.id, family.id, { shoppingItemId: item.id, quantity: "1" }, key()),
      "UNPROCESSABLE",
      "ITEM_NOT_PURCHASED",
    );
  });
});

describe("isolation between families", () => {
  it("returns NOT_FOUND for another family's products and lots", async () => {
    const { user, family, milk } = await setup();
    await stockIn(db, user.id, family.id, { productId: milk.id, quantity: "2" }, key());
    const [lot] = (await getProductStock(db, user.id, milk.id)).lots;

    const mallory = await createTestUser(db, "mallory");
    const malloryFamily = await createFamily(db, mallory.id, { name: "Чужая", ...defaults });

    await expectAppError(getProductStock(db, mallory.id, milk.id), "NOT_FOUND");
    await expectAppError(
      consumeStock(db, mallory.id, milk.id, { quantity: "1" }, key()),
      "NOT_FOUND",
    );
    await expectAppError(writeOffLot(db, mallory.id, lot!.id, key()), "NOT_FOUND");
    await expectAppError(
      adjustLot(db, mallory.id, lot!.id, { actualQuantity: "0" }, key()),
      "NOT_FOUND",
    );
    await expectAppError(getStock(db, mallory.id, family.id), "NOT_FOUND");
    // Using another family's product in one's own family is rejected too.
    await expectAppError(
      stockIn(db, mallory.id, malloryFamily.id, { productId: milk.id, quantity: "1" }, key()),
      "UNPROCESSABLE",
      "PRODUCT_NOT_FOUND",
    );
    expect((await getProductStock(db, user.id, milk.id)).balance).toBe("2");
  });
});
