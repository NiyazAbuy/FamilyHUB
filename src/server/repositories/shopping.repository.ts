import "server-only";

import { and, asc, count, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";

import type { ShoppingItemStatus, ShoppingListStatus } from "@/lib/shopping";
import type { DbExecutor } from "@/server/db/client";
import {
  productCategories,
  products,
  purchaseRecords,
  shoppingItems,
  shoppingLists,
  users,
  type PurchaseRecord,
  type ShoppingItem,
  type ShoppingList,
} from "@/server/db/schema";

// Data access only. Callers (services) verify family membership first and
// pass the verified family ID; every query is scoped by it.

// ---------------------------------------------------------------- lists

export async function findListById(db: DbExecutor, listId: string): Promise<ShoppingList | null> {
  const [list] = await db
    .select()
    .from(shoppingLists)
    .where(and(eq(shoppingLists.id, listId), isNull(shoppingLists.deletedAt)))
    .limit(1);
  return list ?? null;
}

// Locks the list row so archiving and item changes cannot interleave.
export async function lockList(db: DbExecutor, familyId: string, listId: string) {
  const [list] = await db
    .select()
    .from(shoppingLists)
    .where(
      and(
        eq(shoppingLists.id, listId),
        eq(shoppingLists.familyId, familyId),
        isNull(shoppingLists.deletedAt),
      ),
    )
    .for("update")
    .limit(1);
  return list ?? null;
}

export type ListWithCounts = ShoppingList & { activeCount: number; purchasedCount: number };

export async function listListsWithCounts(
  db: DbExecutor,
  familyId: string,
  status: ShoppingListStatus,
): Promise<ListWithCounts[]> {
  const activeCount = sql<number>`count(*) FILTER (WHERE ${shoppingItems.status} = 'ACTIVE')::int`;
  const purchasedCount = sql<number>`count(*) FILTER (WHERE ${shoppingItems.status} = 'PURCHASED')::int`;
  return db
    .select({
      ...shoppingListColumns,
      activeCount,
      purchasedCount,
    })
    .from(shoppingLists)
    .leftJoin(
      shoppingItems,
      and(eq(shoppingItems.listId, shoppingLists.id), isNull(shoppingItems.deletedAt)),
    )
    .where(
      and(
        eq(shoppingLists.familyId, familyId),
        eq(shoppingLists.status, status),
        isNull(shoppingLists.deletedAt),
      ),
    )
    .groupBy(shoppingLists.id)
    .orderBy(desc(shoppingLists.updatedAt));
}

const shoppingListColumns = {
  id: shoppingLists.id,
  familyId: shoppingLists.familyId,
  title: shoppingLists.title,
  status: shoppingLists.status,
  createdBy: shoppingLists.createdBy,
  version: shoppingLists.version,
  createdAt: shoppingLists.createdAt,
  updatedAt: shoppingLists.updatedAt,
  deletedAt: shoppingLists.deletedAt,
};

export async function insertList(
  db: DbExecutor,
  input: { familyId: string; title: string; createdBy: string },
): Promise<ShoppingList> {
  const [list] = await db.insert(shoppingLists).values(input).returning();
  if (!list) throw new Error("Shopping list insert returned no row");
  return list;
}

// Optimistic concurrency: returns null when the version does not match.
export async function updateListVersioned(
  db: DbExecutor,
  input: {
    familyId: string;
    listId: string;
    version: number;
    patch: Partial<Pick<ShoppingList, "title" | "status">>;
  },
): Promise<ShoppingList | null> {
  const [list] = await db
    .update(shoppingLists)
    .set({ ...input.patch, version: sql`${shoppingLists.version} + 1` })
    .where(
      and(
        eq(shoppingLists.id, input.listId),
        eq(shoppingLists.familyId, input.familyId),
        eq(shoppingLists.version, input.version),
        isNull(shoppingLists.deletedAt),
      ),
    )
    .returning();
  return list ?? null;
}

export async function touchList(db: DbExecutor, familyId: string, listId: string) {
  await db
    .update(shoppingLists)
    .set({ updatedAt: sql`now()` })
    .where(and(eq(shoppingLists.id, listId), eq(shoppingLists.familyId, familyId)));
}

export async function softDeleteList(db: DbExecutor, familyId: string, listId: string) {
  const deleted = await db
    .update(shoppingLists)
    .set({ deletedAt: sql`now()`, version: sql`${shoppingLists.version} + 1` })
    .where(
      and(
        eq(shoppingLists.id, listId),
        eq(shoppingLists.familyId, familyId),
        isNull(shoppingLists.deletedAt),
      ),
    )
    .returning({ id: shoppingLists.id });
  return deleted.length > 0;
}

// ---------------------------------------------------------------- items

export type ItemRow = ShoppingItem & { purchasedByName: string | null };

const itemColumns = {
  id: shoppingItems.id,
  familyId: shoppingItems.familyId,
  listId: shoppingItems.listId,
  productId: shoppingItems.productId,
  categoryId: shoppingItems.categoryId,
  name: shoppingItems.name,
  quantity: shoppingItems.quantity,
  unit: shoppingItems.unit,
  note: shoppingItems.note,
  status: shoppingItems.status,
  createdBy: shoppingItems.createdBy,
  purchasedBy: shoppingItems.purchasedBy,
  purchasedAt: shoppingItems.purchasedAt,
  version: shoppingItems.version,
  idempotencyKey: shoppingItems.idempotencyKey,
  createdAt: shoppingItems.createdAt,
  updatedAt: shoppingItems.updatedAt,
  deletedAt: shoppingItems.deletedAt,
};

export async function listItems(db: DbExecutor, familyId: string, listId: string) {
  return db
    .select({ ...itemColumns, purchasedByName: users.firstName })
    .from(shoppingItems)
    .leftJoin(users, eq(users.id, shoppingItems.purchasedBy))
    .where(
      and(
        eq(shoppingItems.familyId, familyId),
        eq(shoppingItems.listId, listId),
        isNull(shoppingItems.deletedAt),
      ),
    )
    .orderBy(asc(shoppingItems.createdAt));
}

export async function findItemById(db: DbExecutor, itemId: string): Promise<ShoppingItem | null> {
  const [item] = await db
    .select()
    .from(shoppingItems)
    .where(and(eq(shoppingItems.id, itemId), isNull(shoppingItems.deletedAt)))
    .limit(1);
  return item ?? null;
}

export async function findItemByIdempotencyKey(
  db: DbExecutor,
  familyId: string,
  key: string,
): Promise<ShoppingItem | null> {
  const [item] = await db
    .select()
    .from(shoppingItems)
    .where(and(eq(shoppingItems.familyId, familyId), eq(shoppingItems.idempotencyKey, key)))
    .limit(1);
  return item ?? null;
}

export async function lockItem(db: DbExecutor, familyId: string, itemId: string) {
  const [item] = await db
    .select()
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.id, itemId),
        eq(shoppingItems.familyId, familyId),
        isNull(shoppingItems.deletedAt),
      ),
    )
    .for("update")
    .limit(1);
  return item ?? null;
}

export type NewItem = {
  familyId: string;
  listId: string;
  productId: string | null;
  categoryId: string | null;
  name: string;
  quantity: string;
  unit: string | null;
  note: string | null;
  createdBy: string;
  idempotencyKey: string | null;
};

export async function insertItem(db: DbExecutor, input: NewItem): Promise<ShoppingItem> {
  const [item] = await db.insert(shoppingItems).values(input).returning();
  if (!item) throw new Error("Shopping item insert returned no row");
  return item;
}

// Inserts many items; rows whose idempotency key already exists are skipped.
export async function insertItemsSkippingDuplicates(db: DbExecutor, rows: NewItem[]) {
  if (rows.length === 0) return [];
  return db
    .insert(shoppingItems)
    .values(rows)
    .onConflictDoNothing({ target: [shoppingItems.familyId, shoppingItems.idempotencyKey] })
    .returning();
}

export async function updateItem(
  db: DbExecutor,
  input: {
    familyId: string;
    itemId: string;
    // Omit to skip the optimistic version check (server-side transitions under a row lock).
    version?: number;
    patch: Partial<
      Pick<
        ShoppingItem,
        | "name"
        | "quantity"
        | "unit"
        | "note"
        | "categoryId"
        | "productId"
        | "status"
        | "purchasedAt"
        | "purchasedBy"
      >
    >;
  },
): Promise<ShoppingItem | null> {
  const [item] = await db
    .update(shoppingItems)
    .set({ ...input.patch, version: sql`${shoppingItems.version} + 1` })
    .where(
      and(
        eq(shoppingItems.id, input.itemId),
        eq(shoppingItems.familyId, input.familyId),
        isNull(shoppingItems.deletedAt),
        input.version === undefined ? undefined : eq(shoppingItems.version, input.version),
      ),
    )
    .returning();
  return item ?? null;
}

export async function softDeleteItem(db: DbExecutor, familyId: string, itemId: string) {
  const deleted = await db
    .update(shoppingItems)
    .set({ deletedAt: sql`now()`, version: sql`${shoppingItems.version} + 1` })
    .where(
      and(
        eq(shoppingItems.id, itemId),
        eq(shoppingItems.familyId, familyId),
        isNull(shoppingItems.deletedAt),
      ),
    )
    .returning({ id: shoppingItems.id });
  return deleted.length > 0;
}

export async function countActiveItems(db: DbExecutor, familyId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(shoppingItems)
    .innerJoin(
      shoppingLists,
      and(
        eq(shoppingLists.id, shoppingItems.listId),
        eq(shoppingLists.status, "ACTIVE"),
        isNull(shoppingLists.deletedAt),
      ),
    )
    .where(
      and(
        eq(shoppingItems.familyId, familyId),
        eq(shoppingItems.status, "ACTIVE" satisfies ShoppingItemStatus),
        isNull(shoppingItems.deletedAt),
      ),
    );
  return row?.value ?? 0;
}

// Distinct names used before in this family, for add-item suggestions.
export async function searchPastItemNames(
  db: DbExecutor,
  familyId: string,
  query: string,
  limit: number,
) {
  const rows = await db
    .selectDistinctOn([sql`lower(${shoppingItems.name})`], {
      name: shoppingItems.name,
      unit: shoppingItems.unit,
      categoryId: shoppingItems.categoryId,
      createdAt: shoppingItems.createdAt,
    })
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.familyId, familyId),
        ilike(shoppingItems.name, `%${escapeLike(query)}%`),
      ),
    )
    .orderBy(sql`lower(${shoppingItems.name})`, desc(shoppingItems.createdAt))
    .limit(limit);
  return rows;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// ---------------------------------------------------------------- purchases

export async function findPurchaseByKey(
  db: DbExecutor,
  familyId: string,
  key: string,
): Promise<PurchaseRecord | null> {
  const [record] = await db
    .select()
    .from(purchaseRecords)
    .where(and(eq(purchaseRecords.familyId, familyId), eq(purchaseRecords.idempotencyKey, key)))
    .limit(1);
  return record ?? null;
}

export async function insertPurchase(
  db: DbExecutor,
  input: {
    familyId: string;
    shoppingItemId: string;
    name: string;
    purchasedBy: string;
    purchasedAt: Date;
    quantity: string;
    unit: string | null;
    idempotencyKey: string;
  },
): Promise<PurchaseRecord> {
  const [record] = await db.insert(purchaseRecords).values(input).returning();
  if (!record) throw new Error("Purchase insert returned no row");
  return record;
}

export async function cancelActivePurchase(
  db: DbExecutor,
  input: { familyId: string; itemId: string; userId: string },
) {
  await db
    .update(purchaseRecords)
    .set({ cancelledAt: sql`now()`, cancelledBy: input.userId })
    .where(
      and(
        eq(purchaseRecords.familyId, input.familyId),
        eq(purchaseRecords.shoppingItemId, input.itemId),
        isNull(purchaseRecords.cancelledAt),
      ),
    );
}

// Newest first; `before` is the purchasedAt/id cursor of the last row seen.
export async function listPurchases(
  db: DbExecutor,
  familyId: string,
  options: { limit: number; before?: { purchasedAt: Date; id: string } },
) {
  const cursor = options.before;
  return db
    .select({
      id: purchaseRecords.id,
      name: purchaseRecords.name,
      quantity: purchaseRecords.quantity,
      unit: purchaseRecords.unit,
      purchasedAt: purchaseRecords.purchasedAt,
      purchasedByName: users.firstName,
      listId: shoppingItems.listId,
      listTitle: shoppingLists.title,
    })
    .from(purchaseRecords)
    .innerJoin(users, eq(users.id, purchaseRecords.purchasedBy))
    .leftJoin(shoppingItems, eq(shoppingItems.id, purchaseRecords.shoppingItemId))
    .leftJoin(shoppingLists, eq(shoppingLists.id, shoppingItems.listId))
    .where(
      and(
        eq(purchaseRecords.familyId, familyId),
        isNull(purchaseRecords.cancelledAt),
        cursor
          ? or(
              lt(purchaseRecords.purchasedAt, cursor.purchasedAt),
              and(
                eq(purchaseRecords.purchasedAt, cursor.purchasedAt),
                lt(purchaseRecords.id, cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(purchaseRecords.purchasedAt), desc(purchaseRecords.id))
    .limit(options.limit);
}

// ---------------------------------------------------------------- catalog lookups

export async function findActiveCategory(db: DbExecutor, familyId: string, categoryId: string) {
  const [category] = await db
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(
      and(
        eq(productCategories.id, categoryId),
        eq(productCategories.familyId, familyId),
        isNull(productCategories.deletedAt),
      ),
    )
    .limit(1);
  return category ?? null;
}

export async function findActiveProduct(db: DbExecutor, familyId: string, productId: string) {
  const [product] = await db
    .select()
    .from(products)
    .where(
      and(eq(products.id, productId), eq(products.familyId, familyId), isNull(products.deletedAt)),
    )
    .limit(1);
  return product ?? null;
}
