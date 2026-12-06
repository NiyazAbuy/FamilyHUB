import "server-only";

import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { fromCents, moneySchema, sumMoney, toCents } from "@/lib/finance";
import { todayIn } from "@/lib/inventory";
import type { UnitCode } from "@/lib/shopping";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { purchaseRecords, shoppingItems } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { findExpenseByKey } from "@/server/repositories/finance.repository";
import { findActivePurchaseForItem } from "@/server/repositories/inventory.repository";

import { requireFamilyMembership } from "./families.service";
import { createExpenseInTransaction, ensureGroceriesCategory } from "./finance.service";
import { loadItemForMember, loadListForMember } from "./shopping.service";

// Prices of purchases and «Записать покупку» (docs/superpowers/specs/
// 2026-12-06-shopping-prices-design.md). Marking an item bought never creates
// an expense; recording a purchase does, from the amount the user confirmed.

export const purchasePriceSchema = z.object({ price: moneySchema.nullable() }).strict();
export const recordPurchaseSchema = z
  .object({ total: moneySchema, categoryId: uuidSchema.nullish() })
  .strict();

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

export async function setPurchasePrice(
  db: Database,
  userId: string,
  itemId: string,
  input: z.infer<typeof purchasePriceSchema>,
): Promise<{ price: string | null }> {
  return db.transaction(async (tx) => {
    const item = await loadItemForMember(tx, userId, itemId);
    if (item.status !== "PURCHASED") throw unprocessable("NOT_PURCHASED");
    const family = await requireFamilyMembership(tx, userId, item.familyId);
    const record = await findActivePurchaseForItem(tx, item.familyId, item.id);
    if (!record) throw unprocessable("NOT_PURCHASED");
    if (record.expenseId) throw unprocessable("ALREADY_RECORDED");
    await tx
      .update(purchaseRecords)
      .set({
        totalPrice: input.price,
        currency: input.price === null ? null : family.defaultCurrency,
      })
      .where(eq(purchaseRecords.id, record.id));
    await notifyFamily(tx, {
      familyId: item.familyId,
      entity: "shopping_item",
      id: item.id,
      op: "updated",
      listId: item.listId,
    });
    return { price: input.price };
  });
}

export type UnrecordedPurchasesDto = {
  items: Array<{
    itemId: string;
    name: string;
    quantity: string | null;
    unit: UnitCode | null;
    price: string | null;
  }>;
  // Sum of the prices entered, and how many items have one.
  sum: string;
  priced: number;
};

async function unrecordedRecords(db: DbExecutor, familyId: string, listId: string, lock = false) {
  const query = db
    .select({ record: purchaseRecords })
    .from(purchaseRecords)
    .innerJoin(shoppingItems, eq(shoppingItems.id, purchaseRecords.shoppingItemId))
    .where(
      and(
        eq(purchaseRecords.familyId, familyId),
        eq(shoppingItems.listId, listId),
        isNull(purchaseRecords.cancelledAt),
        isNull(purchaseRecords.expenseId),
      ),
    )
    .orderBy(desc(purchaseRecords.purchasedAt));
  const rows = lock ? await query.for("update", { of: purchaseRecords }) : await query;
  return rows.map((row) => row.record);
}

export async function getUnrecordedPurchases(
  db: DbExecutor,
  userId: string,
  listId: string,
): Promise<UnrecordedPurchasesDto> {
  const list = await loadListForMember(db, userId, listId);
  const records = await unrecordedRecords(db, list.familyId, list.id);
  const prices = records.flatMap((record) => (record.totalPrice ? [record.totalPrice] : []));
  return {
    items: records.map((record) => ({
      itemId: record.shoppingItemId ?? record.id,
      name: record.name,
      quantity: record.quantity,
      unit: record.unit as UnitCode | null,
      price: record.totalPrice ? fromCents(toCents(record.totalPrice)) : null,
    })),
    sum: sumMoney(prices),
    priced: prices.length,
  };
}

// One expense for the bought, not yet recorded items of a list. Retrying with
// the same key returns the first result.
export async function recordPurchase(
  db: Database,
  userId: string,
  listId: string,
  input: z.infer<typeof recordPurchaseSchema>,
  key: string,
): Promise<{ expenseId: string; count: number }> {
  return db.transaction(async (tx) => {
    const list = await loadListForMember(tx, userId, listId);
    const family = await requireFamilyMembership(tx, userId, list.familyId);
    const expenseKey = `purchase:${key}`;
    const previous = await findExpenseByKey(tx, family.id, expenseKey);
    if (previous) {
      const linked = await tx
        .select({ id: purchaseRecords.id })
        .from(purchaseRecords)
        .where(eq(purchaseRecords.expenseId, previous.id));
      return { expenseId: previous.id, count: linked.length };
    }

    const records = await unrecordedRecords(tx, family.id, list.id, true);
    if (records.length === 0) throw unprocessable("NOTHING_TO_RECORD");
    const categoryId =
      input.categoryId === undefined
        ? await ensureGroceriesCategory(tx, family.id)
        : input.categoryId;
    const expense = await createExpenseInTransaction(
      tx,
      family,
      userId,
      {
        amount: input.total,
        categoryId,
        expenseDate: todayIn(family.timezone),
        comment: list.title,
      },
      expenseKey,
    );
    await tx
      .update(purchaseRecords)
      .set({ expenseId: expense.id })
      .where(
        inArray(
          purchaseRecords.id,
          records.map((record) => record.id),
        ),
      );
    await notifyFamily(tx, {
      familyId: family.id,
      entity: "shopping_list",
      id: list.id,
      op: "updated",
    });
    return { expenseId: expense.id, count: records.length };
  });
}
