import "server-only";

import { z } from "zod";

import { barcodeSchema } from "@/lib/barcode";
import { AppError } from "@/lib/errors/app-error";
import { moneySchema } from "@/lib/finance";
import {
  addDays,
  compareQuantities,
  EXPIRING_SOON_DAYS,
  expiryState,
  fromThousandths,
  subtractQuantities,
  todayIn,
  toThousandths,
  type ExpiryState,
  type InventoryMovementType,
  type InventoryOperationType,
} from "@/lib/inventory";
import {
  ITEM_NAME_MAX,
  normalizeDecimal,
  normalizeName,
  NOTE_MAX,
  quantitySchema,
  unitSchema,
  type UnitCode,
} from "@/lib/shopping";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import type { InventoryLot } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { findProductById } from "@/server/repositories/catalog.repository";
import {
  findActivePurchaseForItem,
  findLotById,
  findMinimum,
  findOperationByKey,
  findOperationForPurchase,
  findOrCreateProduct,
  insertLot,
  insertMovements,
  insertOperation,
  listExpiringLots,
  listLotsWithStock,
  listMovements,
  listStock,
  lockLot,
  lockLotsForConsumption,
  lockProduct,
  setLotRemaining,
  setProductStockUnit,
  updateLotDetails,
  upsertMinimum,
} from "@/server/repositories/inventory.repository";
import {
  findActiveProduct,
  findItemById,
  updateItem,
} from "@/server/repositories/shopping.repository";

import { rememberBarcode } from "./barcodes.service";
import { requireFamilyMembership } from "./families.service";
import { createExpenseInTransaction, ensureGroceriesCategory } from "./finance.service";

// ---------------------------------------------------------------- schemas

const isoDateSchema = z.iso.date();
// Recounts and minimums may be zero.
const nonNegativeQuantitySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim().replace(",", "."))
  .pipe(z.string().regex(/^\d{1,9}(\.\d{1,3})?$/))
  .transform(normalizeDecimal);

export const stockInSchema = z
  .object({
    productId: uuidSchema.optional(),
    productName: z.string().trim().min(1).max(ITEM_NAME_MAX).optional(),
    // Adds the purchase of this shopping item to inventory.
    shoppingItemId: uuidSchema.optional(),
    quantity: quantitySchema,
    unit: unitSchema.optional(),
    expiresOn: isoDateSchema.nullish(),
    note: z.string().trim().max(NOTE_MAX).nullish(),
    // A scanned barcode, remembered for the resulting product.
    barcode: barcodeSchema.optional(),
    // What was paid: recorded as one expense (only when the user typed it).
    price: moneySchema.optional(),
    expenseCategoryId: uuidSchema.nullish(),
  })
  .strict()
  .refine(
    (value) =>
      [value.productId, value.productName, value.shoppingItemId].filter(Boolean).length === 1,
    { message: "Exactly one of productId, productName, shoppingItemId is required" },
  );

export const consumeSchema = z
  .object({ quantity: quantitySchema, lotId: uuidSchema.optional() })
  .strict();
export const adjustSchema = z.object({ actualQuantity: nonNegativeQuantitySchema }).strict();
export const updateLotSchema = z
  .object({
    version: z.number().int().positive(),
    expiresOn: isoDateSchema.nullable().optional(),
    note: z.string().trim().max(NOTE_MAX).nullable().optional(),
  })
  .strict();
export const minimumSchema = z.object({ minimumQuantity: nonNegativeQuantitySchema }).strict();
export const stockQuerySchema = z.object({ query: z.string().trim().max(100).optional() });
export const expiringQuerySchema = z.object({
  days: z.coerce.number().int().min(0).max(90).default(EXPIRING_SOON_DAYS),
});

// ---------------------------------------------------------------- DTOs

export type StockItemDto = {
  productId: string;
  name: string;
  unit: UnitCode | null;
  balance: string;
  minimumQuantity: string | null;
  lowStock: boolean;
  nearestExpiry: string | null;
  expiry: ExpiryState;
};

export type LotDto = {
  id: string;
  quantityRemaining: string;
  unit: UnitCode;
  receivedAt: string;
  expiresOn: string | null;
  expiry: ExpiryState;
  note: string | null;
  version: number;
};

export type MovementDto = {
  id: string;
  type: InventoryMovementType;
  operationType: InventoryOperationType;
  quantityDelta: string;
  createdAt: string;
  createdByName: string | null;
  lotExpiresOn: string | null;
};

export type ProductStockDto = {
  productId: string;
  familyId: string;
  name: string;
  unit: UnitCode | null;
  balance: string;
  minimumQuantity: string | null;
  lowStock: boolean;
  today: string;
  lots: LotDto[];
  movements: MovementDto[];
};

export type ExpiringLotDto = {
  lotId: string;
  productId: string;
  name: string;
  quantityRemaining: string;
  unit: UnitCode;
  expiresOn: string;
  expiry: ExpiryState;
};

function unprocessable(reason: string, extra: Record<string, unknown> = {}): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason, ...extra }] });
}

function isLowStock(balance: string, minimum: string | null): boolean {
  return (
    minimum !== null && toThousandths(minimum) > 0n && compareQuantities(balance, minimum) <= 0
  );
}

function toLotDto(lot: InventoryLot, today: string): LotDto {
  return {
    id: lot.id,
    quantityRemaining: normalizeDecimal(lot.quantityRemaining),
    unit: lot.unit as UnitCode,
    receivedAt: lot.receivedAt.toISOString(),
    expiresOn: lot.expiresOn,
    expiry: expiryState(lot.expiresOn, today),
    note: lot.note,
    version: lot.version,
  };
}

// ---------------------------------------------------------------- guards

async function loadProductForMember(db: DbExecutor, userId: string, productId: string) {
  const product = await findProductById(db, productId);
  if (!product) throw new AppError("NOT_FOUND", "Product not found");
  const family = await requireFamilyMembership(db, userId, product.familyId);
  return { product, family };
}

async function loadLotForMember(db: DbExecutor, userId: string, lotId: string) {
  const lot = await findLotById(db, lotId);
  if (!lot) throw new AppError("NOT_FOUND", "Lot not found");
  const family = await requireFamilyMembership(db, userId, lot.familyId);
  return { lot, family };
}

// A repeated request with the same key returns the original operation; a key
// reused for a different action is rejected.
async function replayed(
  db: DbExecutor,
  familyId: string,
  key: string,
  expected: { type: InventoryOperationType; productId?: string },
) {
  const previous = await findOperationByKey(db, familyId, key);
  if (!previous) return null;
  if (
    previous.type !== expected.type ||
    (expected.productId && previous.productId !== expected.productId)
  ) {
    throw unprocessable("IDEMPOTENCY_KEY_REUSED");
  }
  return previous;
}

async function withIdempotencyRace<T>(
  db: Database,
  familyIdForKey: () => Promise<string>,
  key: string,
  operation: () => Promise<T>,
  onReplay: () => T,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    // A concurrent request with the same key committed first.
    if (isUniqueViolation(error) && (await findOperationByKey(db, await familyIdForKey(), key))) {
      return onReplay();
    }
    throw error;
  }
}

// ---------------------------------------------------------------- operations

export type OperationResult = { productId: string; replayed: boolean; expenseId?: string };

export async function stockIn(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof stockInSchema>,
  key: string,
): Promise<OperationResult> {
  try {
    return await db.transaction(async (tx) => {
      const family = await requireFamilyMembership(tx, userId, familyId);
      const previous = await replayed(tx, familyId, key, { type: "STOCK_IN" });
      if (previous) return { productId: previous.productId, replayed: true };

      let productId: string;
      let purchaseRecordId: string | null = null;
      let purchaseUnit: string | null = null;

      if (input.shoppingItemId) {
        const item = await findItemById(tx, input.shoppingItemId);
        if (!item || item.familyId !== familyId) {
          throw new AppError("NOT_FOUND", "Shopping item not found");
        }
        const purchase = await findActivePurchaseForItem(tx, familyId, item.id);
        if (!purchase) throw unprocessable("ITEM_NOT_PURCHASED");
        if (await findOperationForPurchase(tx, purchase.id)) {
          throw unprocessable("ALREADY_IN_INVENTORY");
        }
        purchaseRecordId = purchase.id;
        purchaseUnit = item.unit;
        const linked = item.productId
          ? await findActiveProduct(tx, familyId, item.productId)
          : null;
        // A free-text purchase gets a catalog product (decision В).
        const product =
          linked ??
          (await findOrCreateProduct(tx, {
            familyId,
            name: item.name,
            normalizedName: normalizeName(item.name),
            categoryId: item.categoryId,
          }));
        if (!item.productId) {
          await updateItem(tx, { familyId, itemId: item.id, patch: { productId: product.id } });
        }
        productId = product.id;
      } else if (input.productId) {
        const product = await findActiveProduct(tx, familyId, input.productId);
        if (!product) throw unprocessable("PRODUCT_NOT_FOUND");
        productId = product.id;
      } else {
        const name = input.productName ?? "";
        productId = (
          await findOrCreateProduct(tx, {
            familyId,
            name,
            normalizedName: normalizeName(name),
            categoryId: null,
          })
        ).id;
      }

      // One unit per product, fixed by the first stock-in (decision Б).
      const product = await lockProduct(tx, familyId, productId);
      if (!product) throw unprocessable("PRODUCT_NOT_FOUND");
      const unit = input.unit ?? product.stockUnit ?? purchaseUnit ?? product.defaultUnit ?? "pcs";
      if (product.stockUnit && product.stockUnit !== unit) {
        throw unprocessable("UNIT_MISMATCH", { unit: product.stockUnit });
      }
      if (!product.stockUnit) await setProductStockUnit(tx, productId, unit);

      const operation = await insertOperation(tx, {
        familyId,
        productId,
        type: "STOCK_IN",
        quantity: input.quantity,
        idempotencyKey: key,
        purchaseRecordId,
        createdBy: userId,
      });
      const lot = await insertLot(tx, {
        familyId,
        productId,
        quantityRemaining: input.quantity,
        unit,
        expiresOn: input.expiresOn ?? null,
        note: input.note || null,
        createdBy: userId,
      });
      await insertMovements(tx, [
        {
          familyId,
          operationId: operation.id,
          lotId: lot.id,
          type: "IN",
          quantityDelta: input.quantity,
          createdBy: userId,
        },
      ]);
      await logActivity(tx, {
        familyId,
        userId,
        action: "inventory.stocked",
        entityId: productId,
        metadata: { title: product.name, quantity: input.quantity, unit },
      });
      if (input.barcode) {
        await rememberBarcode(tx, { familyId, productId, code: input.barcode, userId });
      }
      let expenseId: string | undefined;
      if (input.price) {
        // Same transaction and a key derived from the operation's: a repeated
        // stock-in never records the expense twice.
        expenseId = (
          await createExpenseInTransaction(
            tx,
            family,
            userId,
            {
              amount: input.price,
              // Not chosen → «Продукты»; null → no category.
              categoryId:
                input.expenseCategoryId === undefined
                  ? await ensureGroceriesCategory(tx, familyId)
                  : input.expenseCategoryId,
              expenseDate: todayIn(family.timezone),
              comment: product.name,
            },
            `stock-in:${key}`,
          )
        ).id;
      }
      await notifyFamily(tx, { familyId, entity: "inventory", id: productId, op: "updated" });
      if (input.shoppingItemId) {
        await notifyFamily(tx, {
          familyId,
          entity: "shopping_item",
          id: input.shoppingItemId,
          op: "updated",
        });
      }
      return { productId, replayed: false, ...(expenseId ? { expenseId } : {}) };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const previous = await findOperationByKey(db, familyId, key);
      if (previous) return { productId: previous.productId, replayed: true };
      // The same purchase was added concurrently with a different key.
      if (input.shoppingItemId) throw unprocessable("ALREADY_IN_INVENTORY");
    }
    throw error;
  }
}

// Consumes from lots in FIFO order, or from one chosen lot. Fails without any
// change when there is not enough stock.
export async function consumeStock(
  db: Database,
  userId: string,
  productId: string,
  input: z.infer<typeof consumeSchema>,
  key: string,
): Promise<OperationResult> {
  let familyId = "";
  return withIdempotencyRace(
    db,
    async () => familyId,
    key,
    () =>
      db.transaction(async (tx) => {
        const { product } = await loadProductForMember(tx, userId, productId);
        familyId = product.familyId;
        if (await replayed(tx, familyId, key, { type: "CONSUME", productId })) {
          return { productId, replayed: true };
        }

        const lots = await lockLotsForConsumption(tx, familyId, productId, input.lotId);
        if (input.lotId && lots.length === 0) {
          const lot = await findLotById(tx, input.lotId);
          if (!lot || lot.familyId !== familyId || lot.productId !== productId) {
            throw new AppError("NOT_FOUND", "Lot not found");
          }
        }
        const available = lots.reduce((sum, lot) => sum + toThousandths(lot.quantityRemaining), 0n);
        let needed = toThousandths(input.quantity);
        if (available < needed) {
          throw unprocessable("INSUFFICIENT_STOCK", { available: fromThousandths(available) });
        }

        const operation = await insertOperation(tx, {
          familyId,
          productId,
          type: "CONSUME",
          quantity: input.quantity,
          idempotencyKey: key,
          createdBy: userId,
        });
        const movements = [];
        for (const lot of lots) {
          if (needed === 0n) break;
          const remaining = toThousandths(lot.quantityRemaining);
          const take = remaining < needed ? remaining : needed;
          needed -= take;
          movements.push({
            familyId,
            operationId: operation.id,
            lotId: lot.id,
            type: "OUT" as const,
            quantityDelta: fromThousandths(-take),
            createdBy: userId,
          });
          await setLotRemaining(tx, lot.id, fromThousandths(remaining - take));
        }
        await insertMovements(tx, movements);
        await logActivity(tx, {
          familyId,
          userId,
          action: "inventory.consumed",
          entityId: productId,
          metadata: {
            title: product.name,
            quantity: input.quantity,
            ...(product.stockUnit ? { unit: product.stockUnit } : {}),
          },
        });
        await notifyFamily(tx, { familyId, entity: "inventory", id: productId, op: "updated" });
        return { productId, replayed: false };
      }),
    () => ({ productId, replayed: true }),
  );
}

// Recount: sets a lot to the counted quantity through an adjustment movement.
export async function adjustLot(
  db: Database,
  userId: string,
  lotId: string,
  input: z.infer<typeof adjustSchema>,
  key: string,
): Promise<OperationResult> {
  return lotOperation(db, userId, lotId, key, "ADJUST", (lot) => {
    const delta = subtractQuantities(input.actualQuantity, normalizeDecimal(lot.quantityRemaining));
    return {
      quantity: input.actualQuantity,
      movement: toThousandths(delta) === 0n ? null : { type: "ADJUSTMENT", delta },
      remaining: input.actualQuantity,
    };
  });
}

// Writes off everything left in a lot (spoiled or expired).
export async function writeOffLot(
  db: Database,
  userId: string,
  lotId: string,
  key: string,
): Promise<OperationResult> {
  return lotOperation(db, userId, lotId, key, "WRITE_OFF", (lot) => {
    const remaining = normalizeDecimal(lot.quantityRemaining);
    if (toThousandths(remaining) === 0n) throw unprocessable("NOTHING_TO_WRITE_OFF");
    return {
      quantity: remaining,
      movement: { type: "EXPIRED", delta: `-${remaining}` },
      remaining: "0",
    };
  });
}

async function lotOperation(
  db: Database,
  userId: string,
  lotId: string,
  key: string,
  type: "ADJUST" | "WRITE_OFF",
  plan: (lot: InventoryLot) => {
    quantity: string;
    movement: { type: InventoryMovementType; delta: string } | null;
    remaining: string;
  },
): Promise<OperationResult> {
  let familyId = "";
  let productId = "";
  return withIdempotencyRace(
    db,
    async () => familyId,
    key,
    () =>
      db.transaction(async (tx) => {
        const { lot: found } = await loadLotForMember(tx, userId, lotId);
        familyId = found.familyId;
        productId = found.productId;
        if (await replayed(tx, familyId, key, { type, productId })) {
          return { productId, replayed: true };
        }
        const lot = await lockLot(tx, familyId, lotId);
        if (!lot) throw new AppError("NOT_FOUND", "Lot not found");

        const { quantity, movement, remaining } = plan(lot);
        const operation = await insertOperation(tx, {
          familyId,
          productId,
          type,
          quantity,
          idempotencyKey: key,
          createdBy: userId,
        });
        if (movement) {
          await insertMovements(tx, [
            {
              familyId,
              operationId: operation.id,
              lotId,
              type: movement.type,
              quantityDelta: movement.delta,
              createdBy: userId,
            },
          ]);
          await setLotRemaining(tx, lotId, remaining);
        }
        if (type === "WRITE_OFF") {
          const product = await findProductById(tx, productId);
          await logActivity(tx, {
            familyId,
            userId,
            action: "inventory.written_off",
            entityId: productId,
            metadata: { title: product?.name ?? "", quantity, unit: lot.unit },
          });
        }
        await notifyFamily(tx, { familyId, entity: "inventory", id: productId, op: "updated" });
        return { productId, replayed: false };
      }),
    () => ({ productId, replayed: true }),
  );
}

// Expiration date and note only: quantities change through operations.
export async function changeLot(
  db: Database,
  userId: string,
  lotId: string,
  input: z.infer<typeof updateLotSchema>,
): Promise<LotDto> {
  return db.transaction(async (tx) => {
    const { lot, family } = await loadLotForMember(tx, userId, lotId);
    const { version, ...patch } = input;
    const updated = await updateLotDetails(tx, {
      familyId: lot.familyId,
      lotId,
      version,
      patch: { ...patch, note: patch.note === undefined ? undefined : patch.note || null },
    });
    if (!updated) throw new AppError("CONFLICT", "Lot was changed by someone else");
    await notifyFamily(tx, {
      familyId: lot.familyId,
      entity: "inventory",
      id: lot.productId,
      op: "updated",
    });
    return toLotDto(updated, todayIn(family.timezone));
  });
}

export async function setMinimumStock(
  db: Database,
  userId: string,
  productId: string,
  input: z.infer<typeof minimumSchema>,
) {
  await db.transaction(async (tx) => {
    const { product } = await loadProductForMember(tx, userId, productId);
    await upsertMinimum(tx, {
      familyId: product.familyId,
      productId,
      minimumQuantity: input.minimumQuantity,
    });
    await notifyFamily(tx, {
      familyId: product.familyId,
      entity: "inventory",
      id: productId,
      op: "updated",
    });
  });
}

// ---------------------------------------------------------------- queries

export async function getStock(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query?: string,
): Promise<StockItemDto[]> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const today = todayIn(family.timezone);
  const rows = await listStock(db, familyId, query ? normalizeName(query) : undefined);
  return rows.map((row) => {
    const balance = normalizeDecimal(row.balance);
    const minimum = row.minimumQuantity === null ? null : normalizeDecimal(row.minimumQuantity);
    return {
      productId: row.productId,
      name: row.name,
      unit: row.unit as UnitCode | null,
      balance,
      minimumQuantity: minimum,
      lowStock: isLowStock(balance, minimum),
      nearestExpiry: row.nearestExpiry,
      expiry: expiryState(row.nearestExpiry, today),
    };
  });
}

const HISTORY_LIMIT = 50;

export async function getProductStock(
  db: DbExecutor,
  userId: string,
  productId: string,
): Promise<ProductStockDto> {
  const { product, family } = await loadProductForMember(db, userId, productId);
  const today = todayIn(family.timezone);
  const [lots, movements, minimumRaw] = await Promise.all([
    listLotsWithStock(db, product.familyId, productId),
    listMovements(db, product.familyId, productId, HISTORY_LIMIT),
    findMinimum(db, product.familyId, productId),
  ]);
  const balance = fromThousandths(
    lots.reduce((sum, lot) => sum + toThousandths(lot.quantityRemaining), 0n),
  );
  const minimum = minimumRaw === null ? null : normalizeDecimal(minimumRaw);
  return {
    productId,
    familyId: product.familyId,
    name: product.name,
    unit: product.stockUnit as UnitCode | null,
    balance,
    minimumQuantity: minimum,
    lowStock: isLowStock(balance, minimum),
    today,
    lots: lots.map((lot) => toLotDto(lot, today)),
    movements: movements.map((movement) => ({
      id: movement.id,
      type: movement.type,
      operationType: movement.operationType,
      quantityDelta: normalizeDecimal(movement.quantityDelta),
      createdAt: movement.createdAt.toISOString(),
      createdByName: movement.createdByName,
      lotExpiresOn: movement.lotExpiresOn,
    })),
  };
}

export async function getExpiringLots(
  db: DbExecutor,
  userId: string,
  familyId: string,
  days: number = EXPIRING_SOON_DAYS,
): Promise<{ today: string; lots: ExpiringLotDto[] }> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const today = todayIn(family.timezone);
  const rows = await listExpiringLots(db, familyId, addDays(today, days));
  return {
    today,
    lots: rows.map((row) => ({
      lotId: row.lotId,
      productId: row.productId,
      name: row.name,
      quantityRemaining: normalizeDecimal(row.quantityRemaining),
      unit: row.unit as UnitCode,
      expiresOn: row.expiresOn ?? today,
      expiry: expiryState(row.expiresOn, today),
    })),
  };
}
