import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";

import type { InventoryMovementType, InventoryOperationType } from "@/lib/inventory";
import type { DbExecutor } from "@/server/db/client";
import {
  inventoryLots,
  inventoryMovements,
  inventoryOperations,
  inventorySettings,
  products,
  purchaseRecords,
  users,
  type InventoryLot,
  type InventoryOperation,
  type Product,
} from "@/server/db/schema";

import { escapeLike } from "./shopping.repository";

// Data access only. Services verify membership and pass the family ID.

export async function findOperationByKey(
  db: DbExecutor,
  familyId: string,
  key: string,
): Promise<InventoryOperation | null> {
  const [operation] = await db
    .select()
    .from(inventoryOperations)
    .where(
      and(eq(inventoryOperations.familyId, familyId), eq(inventoryOperations.idempotencyKey, key)),
    )
    .limit(1);
  return operation ?? null;
}

export async function findOperationForPurchase(db: DbExecutor, purchaseRecordId: string) {
  const [operation] = await db
    .select({ id: inventoryOperations.id })
    .from(inventoryOperations)
    .where(eq(inventoryOperations.purchaseRecordId, purchaseRecordId))
    .limit(1);
  return operation ?? null;
}

export async function findActivePurchaseForItem(db: DbExecutor, familyId: string, itemId: string) {
  const [record] = await db
    .select()
    .from(purchaseRecords)
    .where(
      and(
        eq(purchaseRecords.familyId, familyId),
        eq(purchaseRecords.shoppingItemId, itemId),
        isNull(purchaseRecords.cancelledAt),
      ),
    )
    .limit(1);
  return record ?? null;
}

export async function lockProduct(
  db: DbExecutor,
  familyId: string,
  productId: string,
): Promise<Product | null> {
  const [product] = await db
    .select()
    .from(products)
    .where(
      and(eq(products.id, productId), eq(products.familyId, familyId), isNull(products.deletedAt)),
    )
    .for("update")
    .limit(1);
  return product ?? null;
}

// Finds an active product by normalized name or creates it; safe under
// concurrent creation thanks to the unique index.
export async function findOrCreateProduct(
  db: DbExecutor,
  input: { familyId: string; name: string; normalizedName: string; categoryId: string | null },
): Promise<Product> {
  await db
    .insert(products)
    .values({
      familyId: input.familyId,
      name: input.name,
      normalizedName: input.normalizedName,
      categoryId: input.categoryId,
    })
    .onConflictDoNothing();
  const [product] = await db
    .select()
    .from(products)
    .where(
      and(
        eq(products.familyId, input.familyId),
        eq(products.normalizedName, input.normalizedName),
        isNull(products.deletedAt),
      ),
    )
    .limit(1);
  if (!product) throw new Error("Product lookup after insert returned no row");
  return product;
}

export async function setProductStockUnit(db: DbExecutor, productId: string, unit: string) {
  await db.update(products).set({ stockUnit: unit }).where(eq(products.id, productId));
}

export async function insertOperation(
  db: DbExecutor,
  input: {
    familyId: string;
    productId: string;
    type: InventoryOperationType;
    quantity: string;
    idempotencyKey: string;
    purchaseRecordId?: string | null;
    createdBy: string;
  },
): Promise<InventoryOperation> {
  const [operation] = await db.insert(inventoryOperations).values(input).returning();
  if (!operation) throw new Error("Inventory operation insert returned no row");
  return operation;
}

export async function insertLot(
  db: DbExecutor,
  input: {
    familyId: string;
    productId: string;
    quantityRemaining: string;
    unit: string;
    expiresOn: string | null;
    note: string | null;
    createdBy: string;
  },
): Promise<InventoryLot> {
  const [lot] = await db.insert(inventoryLots).values(input).returning();
  if (!lot) throw new Error("Inventory lot insert returned no row");
  return lot;
}

export async function insertMovements(
  db: DbExecutor,
  rows: Array<{
    familyId: string;
    operationId: string;
    lotId: string;
    type: InventoryMovementType;
    quantityDelta: string;
    createdBy: string;
  }>,
) {
  if (rows.length > 0) await db.insert(inventoryMovements).values(rows);
}

export async function setLotRemaining(db: DbExecutor, lotId: string, quantityRemaining: string) {
  await db
    .update(inventoryLots)
    .set({ quantityRemaining, version: sql`${inventoryLots.version} + 1` })
    .where(eq(inventoryLots.id, lotId));
}

// Locks the product's lots that still have stock, in FIFO order
// (received first, then created first).
export async function lockLotsForConsumption(
  db: DbExecutor,
  familyId: string,
  productId: string,
  lotId?: string,
): Promise<InventoryLot[]> {
  return db
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.familyId, familyId),
        eq(inventoryLots.productId, productId),
        isNull(inventoryLots.deletedAt),
        gt(inventoryLots.quantityRemaining, "0"),
        lotId ? eq(inventoryLots.id, lotId) : undefined,
      ),
    )
    .orderBy(asc(inventoryLots.receivedAt), asc(inventoryLots.createdAt), asc(inventoryLots.id))
    .for("update");
}

export async function findLotById(db: DbExecutor, lotId: string): Promise<InventoryLot | null> {
  const [lot] = await db
    .select()
    .from(inventoryLots)
    .where(and(eq(inventoryLots.id, lotId), isNull(inventoryLots.deletedAt)))
    .limit(1);
  return lot ?? null;
}

export async function lockLot(db: DbExecutor, familyId: string, lotId: string) {
  const [lot] = await db
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.id, lotId),
        eq(inventoryLots.familyId, familyId),
        isNull(inventoryLots.deletedAt),
      ),
    )
    .for("update")
    .limit(1);
  return lot ?? null;
}

export async function updateLotDetails(
  db: DbExecutor,
  input: {
    familyId: string;
    lotId: string;
    version: number;
    patch: { expiresOn?: string | null; note?: string | null };
  },
): Promise<InventoryLot | null> {
  const [lot] = await db
    .update(inventoryLots)
    .set({ ...input.patch, version: sql`${inventoryLots.version} + 1` })
    .where(
      and(
        eq(inventoryLots.id, input.lotId),
        eq(inventoryLots.familyId, input.familyId),
        eq(inventoryLots.version, input.version),
        isNull(inventoryLots.deletedAt),
      ),
    )
    .returning();
  return lot ?? null;
}

export async function upsertMinimum(
  db: DbExecutor,
  input: { familyId: string; productId: string; minimumQuantity: string },
) {
  await db
    .insert(inventorySettings)
    .values(input)
    .onConflictDoUpdate({
      target: [inventorySettings.familyId, inventorySettings.productId],
      set: { minimumQuantity: input.minimumQuantity },
    });
}

// Products that were ever stocked or have a minimum, with their balance and
// the nearest expiration among lots that still hold stock.
export async function listStock(db: DbExecutor, familyId: string, query?: string) {
  const balance = sql<string>`coalesce(sum(${inventoryLots.quantityRemaining}), 0)::text`;
  const nearestExpiry = sql<
    string | null
  >`(min(${inventoryLots.expiresOn}) FILTER (WHERE ${inventoryLots.quantityRemaining} > 0))::text`;
  return db
    .select({
      productId: products.id,
      name: products.name,
      unit: products.stockUnit,
      categoryId: products.categoryId,
      balance,
      nearestExpiry,
      minimumQuantity: inventorySettings.minimumQuantity,
    })
    .from(products)
    .leftJoin(
      inventoryLots,
      and(eq(inventoryLots.productId, products.id), isNull(inventoryLots.deletedAt)),
    )
    .leftJoin(inventorySettings, eq(inventorySettings.productId, products.id))
    .where(
      and(
        eq(products.familyId, familyId),
        isNull(products.deletedAt),
        or(isNotNull(products.stockUnit), isNotNull(inventorySettings.id)),
        query ? ilike(products.normalizedName, `%${escapeLike(query)}%`) : undefined,
      ),
    )
    .groupBy(products.id, inventorySettings.minimumQuantity)
    .orderBy(asc(products.normalizedName));
}

export async function findMinimum(db: DbExecutor, familyId: string, productId: string) {
  const [setting] = await db
    .select({ minimumQuantity: inventorySettings.minimumQuantity })
    .from(inventorySettings)
    .where(
      and(eq(inventorySettings.familyId, familyId), eq(inventorySettings.productId, productId)),
    )
    .limit(1);
  return setting?.minimumQuantity ?? null;
}

export async function listLotsWithStock(db: DbExecutor, familyId: string, productId: string) {
  return db
    .select()
    .from(inventoryLots)
    .where(
      and(
        eq(inventoryLots.familyId, familyId),
        eq(inventoryLots.productId, productId),
        isNull(inventoryLots.deletedAt),
        gt(inventoryLots.quantityRemaining, "0"),
      ),
    )
    .orderBy(asc(inventoryLots.receivedAt), asc(inventoryLots.createdAt), asc(inventoryLots.id));
}

export async function listMovements(
  db: DbExecutor,
  familyId: string,
  productId: string,
  limit: number,
) {
  return db
    .select({
      id: inventoryMovements.id,
      type: inventoryMovements.type,
      operationType: inventoryOperations.type,
      quantityDelta: inventoryMovements.quantityDelta,
      createdAt: inventoryMovements.createdAt,
      createdByName: users.firstName,
      lotId: inventoryMovements.lotId,
      lotExpiresOn: inventoryLots.expiresOn,
    })
    .from(inventoryMovements)
    .innerJoin(inventoryOperations, eq(inventoryOperations.id, inventoryMovements.operationId))
    .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryMovements.lotId))
    .innerJoin(users, eq(users.id, inventoryMovements.createdBy))
    .where(
      and(eq(inventoryMovements.familyId, familyId), eq(inventoryOperations.productId, productId)),
    )
    .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.id))
    .limit(limit);
}

// Lots with stock that expire on or before `untilDate` (including expired ones).
export async function listExpiringLots(db: DbExecutor, familyId: string, untilDate: string) {
  return db
    .select({
      lotId: inventoryLots.id,
      productId: products.id,
      name: products.name,
      quantityRemaining: inventoryLots.quantityRemaining,
      unit: inventoryLots.unit,
      expiresOn: inventoryLots.expiresOn,
    })
    .from(inventoryLots)
    .innerJoin(products, eq(products.id, inventoryLots.productId))
    .where(
      and(
        eq(inventoryLots.familyId, familyId),
        isNull(inventoryLots.deletedAt),
        gt(inventoryLots.quantityRemaining, "0"),
        isNotNull(inventoryLots.expiresOn),
        lte(inventoryLots.expiresOn, untilDate),
      ),
    )
    .orderBy(asc(inventoryLots.expiresOn), asc(products.normalizedName));
}

// Whether each item's effective purchase was already added to inventory.
export async function itemsInInventory(db: DbExecutor, itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await db
    .select({ itemId: purchaseRecords.shoppingItemId })
    .from(purchaseRecords)
    .innerJoin(inventoryOperations, eq(inventoryOperations.purchaseRecordId, purchaseRecords.id))
    .where(
      and(inArray(purchaseRecords.shoppingItemId, itemIds), isNull(purchaseRecords.cancelledAt)),
    );
  return new Set(rows.map((row) => row.itemId).filter((id): id is string => id !== null));
}
