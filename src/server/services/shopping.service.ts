import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { fromCents, toCents } from "@/lib/finance";
import {
  ITEM_NAME_MAX,
  normalizeDecimal,
  LIST_TITLE_MAX,
  normalizeName,
  NOTE_MAX,
  quantitySchema,
  SHOPPING_LIST_STATUSES,
  unitSchema,
  type ShoppingItemStatus,
  type ShoppingListStatus,
  type UnitCode,
} from "@/lib/shopping";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import { purchaseRecords, type ShoppingItem, type ShoppingList } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { searchProducts } from "@/server/repositories/catalog.repository";
import { itemsInInventory } from "@/server/repositories/inventory.repository";
import {
  cancelActivePurchase,
  countActiveItems,
  findActiveCategory,
  findActiveProduct,
  findItemById,
  findItemByIdempotencyKey,
  findListById,
  findPurchaseByKey,
  insertItem,
  insertList,
  insertPurchase,
  listItems,
  listListsWithCounts,
  listPurchases,
  lockItem,
  lockList,
  searchPastItemNames,
  softDeleteItem,
  softDeleteList,
  touchList,
  updateItem,
  updateListVersioned,
  type ItemRow,
} from "@/server/repositories/shopping.repository";

import { requireFamilyMembership } from "./families.service";
import { estimateFor, loadPriceMemory } from "./price-memory";
import { queueShoppingAdded } from "./notifications.service";

// ---------------------------------------------------------------- schemas

const titleSchema = z.string().trim().min(1).max(LIST_TITLE_MAX);
const versionSchema = z.number().int().positive();
const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));

export const createListSchema = z.object({ title: titleSchema }).strict();

export const listQuerySchema = z.object({
  status: z.enum(SHOPPING_LIST_STATUSES).default("ACTIVE"),
});

export const updateListSchema = z
  .object({
    version: versionSchema,
    title: titleSchema.optional(),
    status: z.enum(SHOPPING_LIST_STATUSES).optional(),
  })
  .strict()
  .refine((value) => value.title !== undefined || value.status !== undefined, {
    message: "Nothing to update",
  });

export const createItemSchema = z
  .object({
    name: z.string().trim().min(1).max(ITEM_NAME_MAX),
    quantity: quantitySchema.default("1"),
    unit: unitSchema.nullish(),
    note: nullableText(NOTE_MAX),
    productId: uuidSchema.nullish(),
    categoryId: uuidSchema.nullish(),
  })
  .strict();

export const updateItemSchema = z
  .object({
    version: versionSchema,
    name: z.string().trim().min(1).max(ITEM_NAME_MAX).optional(),
    quantity: quantitySchema.optional(),
    unit: unitSchema.nullable().optional(),
    note: nullableText(NOTE_MAX).optional(),
    categoryId: uuidSchema.nullable().optional(),
    // PURCHASED is set only by the purchase action, which records history.
    status: z.enum(["ACTIVE", "CANCELLED"]).optional(),
  })
  .strict();

export const suggestionQuerySchema = z.object({ query: z.string().trim().min(1).max(100) });

export const historyQuerySchema = z.object({
  before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z_[0-9a-f-]{36}$/)
    .optional(),
});

// ---------------------------------------------------------------- DTOs

export type ShoppingListDto = {
  id: string;
  title: string;
  status: ShoppingListStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ShoppingListSummaryDto = ShoppingListDto & {
  activeCount: number;
  purchasedCount: number;
};

export type ShoppingItemDto = {
  id: string;
  listId: string;
  productId: string | null;
  categoryId: string | null;
  name: string;
  quantity: string;
  unit: UnitCode | null;
  note: string | null;
  status: ShoppingItemStatus;
  version: number;
  purchasedAt: string | null;
  purchasedByName: string | null;
  // The purchase was added to household inventory.
  inInventory: boolean;
  createdAt: string;
  // Active items: the cost at the last price paid for this name.
  estimate: string | null;
  // Bought items: the price entered for this purchase, and whether it was
  // already recorded as an expense («Записать покупку»).
  price: string | null;
  recorded: boolean;
};

function toListDto(list: ShoppingList): ShoppingListDto {
  return {
    id: list.id,
    title: list.title,
    status: list.status,
    version: list.version,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  };
}

function toItemDto(item: ShoppingItem | ItemRow, inInventory = false): ShoppingItemDto {
  return {
    id: item.id,
    listId: item.listId,
    productId: item.productId,
    categoryId: item.categoryId,
    name: item.name,
    quantity: normalizeDecimal(item.quantity),
    unit: item.unit as UnitCode | null,
    note: item.note,
    status: item.status,
    version: item.version,
    purchasedAt: item.purchasedAt?.toISOString() ?? null,
    purchasedByName: "purchasedByName" in item ? item.purchasedByName : null,
    inInventory,
    createdAt: item.createdAt.toISOString(),
    estimate: null,
    price: null,
    recorded: false,
  };
}

// ---------------------------------------------------------------- guards

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

// Unknown IDs and IDs from other families both produce 404.
export async function loadListForMember(db: DbExecutor, userId: string, listId: string) {
  const list = await findListById(db, listId);
  if (!list) throw new AppError("NOT_FOUND", "Shopping list not found");
  await requireFamilyMembership(db, userId, list.familyId);
  return list;
}

export async function loadItemForMember(db: DbExecutor, userId: string, itemId: string) {
  const item = await findItemById(db, itemId);
  if (!item) throw new AppError("NOT_FOUND", "Shopping item not found");
  await requireFamilyMembership(db, userId, item.familyId);
  return item;
}

// One item, for members of its family only (the Telegram bot moves items
// between lists by re-adding them).
export async function getShoppingItem(
  db: DbExecutor,
  userId: string,
  itemId: string,
): Promise<ShoppingItemDto> {
  return toItemDto(await loadItemForMember(db, userId, itemId));
}

// Locks the list and rejects changes to archived lists.
async function lockEditableList(db: DbExecutor, familyId: string, listId: string) {
  const list = await lockList(db, familyId, listId);
  if (!list) throw new AppError("NOT_FOUND", "Shopping list not found");
  if (list.status === "ARCHIVED") throw unprocessable("LIST_ARCHIVED");
  return list;
}

// Product and category must be active and belong to the same family (also
// enforced by composite foreign keys).
async function resolveReferences(
  db: DbExecutor,
  familyId: string,
  input: { productId?: string | null; categoryId?: string | null },
) {
  const product = input.productId ? await findActiveProduct(db, familyId, input.productId) : null;
  if (input.productId && !product) throw unprocessable("PRODUCT_NOT_FOUND");
  if (input.categoryId && !(await findActiveCategory(db, familyId, input.categoryId))) {
    throw unprocessable("CATEGORY_NOT_FOUND");
  }
  return product;
}

// ---------------------------------------------------------------- lists

export async function getShoppingLists(
  db: DbExecutor,
  userId: string,
  familyId: string,
  status: ShoppingListStatus,
): Promise<ShoppingListSummaryDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  const lists = await listListsWithCounts(db, familyId, status);
  return lists.map((list) => ({
    ...toListDto(list),
    activeCount: list.activeCount,
    purchasedCount: list.purchasedCount,
  }));
}

export async function createShoppingList(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createListSchema>,
): Promise<ShoppingListDto> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const list = await insertList(tx, { familyId, title: input.title, createdBy: userId });
    await notifyFamily(tx, { familyId, entity: "shopping_list", id: list.id, op: "created" });
    await logActivity(tx, {
      familyId,
      userId,
      action: "shopping_list.created",
      entityId: list.id,
      metadata: { title: list.title },
    });
    return toListDto(list);
  });
}

export async function getShoppingList(db: DbExecutor, userId: string, listId: string) {
  const list = await loadListForMember(db, userId, listId);
  const items = await listItems(db, list.familyId, list.id);
  const stocked = await itemsInInventory(
    db,
    items.filter((item) => item.status === "PURCHASED").map((item) => item.id),
  );
  const family = await requireFamilyMembership(db, userId, list.familyId);
  const memory = await loadPriceMemory(db, list.familyId);
  const bought = items.filter((item) => item.status === "PURCHASED").map((item) => item.id);
  const purchases = bought.length
    ? await db
        .select({
          itemId: purchaseRecords.shoppingItemId,
          price: purchaseRecords.totalPrice,
          expenseId: purchaseRecords.expenseId,
        })
        .from(purchaseRecords)
        .where(
          and(
            eq(purchaseRecords.familyId, list.familyId),
            inArray(purchaseRecords.shoppingItemId, bought),
            isNull(purchaseRecords.cancelledAt),
          ),
        )
    : [];
  const purchaseOf = new Map(purchases.map((row) => [row.itemId, row]));
  return {
    list: toListDto(list),
    familyId: list.familyId,
    currency: family.defaultCurrency,
    items: items.map((item) => {
      const dto = toItemDto(item, stocked.has(item.id));
      if (item.status === "ACTIVE") {
        dto.estimate = estimateFor(memory, { ...item, quantity: dto.quantity });
      }
      const purchase = purchaseOf.get(item.id);
      if (purchase) {
        dto.price = purchase.price ? fromCents(toCents(purchase.price)) : null;
        dto.recorded = purchase.expenseId !== null;
      }
      return dto;
    }),
  };
}

export async function changeShoppingList(
  db: Database,
  userId: string,
  listId: string,
  input: z.infer<typeof updateListSchema>,
): Promise<ShoppingListDto> {
  return db.transaction(async (tx) => {
    const list = await loadListForMember(tx, userId, listId);
    // An archived list can only be restored; restoring may rename it at the same time.
    if (list.status === "ARCHIVED" && input.status !== "ACTIVE") {
      throw unprocessable("LIST_ARCHIVED");
    }
    const updated = await updateListVersioned(tx, {
      familyId: list.familyId,
      listId,
      version: input.version,
      patch: { title: input.title, status: input.status },
    });
    if (!updated) throw new AppError("CONFLICT", "Shopping list was changed by someone else");
    if (list.status !== "ARCHIVED" && updated.status === "ARCHIVED") {
      await logActivity(tx, {
        familyId: list.familyId,
        userId,
        action: "shopping_list.archived",
        entityId: listId,
        metadata: { title: updated.title },
      });
    }
    await notifyFamily(tx, {
      familyId: list.familyId,
      entity: "shopping_list",
      id: listId,
      op: "updated",
    });
    return toListDto(updated);
  });
}

export async function removeShoppingList(db: Database, userId: string, listId: string) {
  await db.transaction(async (tx) => {
    const list = await loadListForMember(tx, userId, listId);
    await softDeleteList(tx, list.familyId, listId);
    await notifyFamily(tx, {
      familyId: list.familyId,
      entity: "shopping_list",
      id: listId,
      op: "deleted",
    });
  });
}

// ---------------------------------------------------------------- items

export async function addShoppingItem(
  db: Database,
  userId: string,
  listId: string,
  input: z.infer<typeof createItemSchema>,
  idempotencyKey: string | null,
): Promise<{ item: ShoppingItemDto; created: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      const list = await loadListForMember(tx, userId, listId);
      if (idempotencyKey) {
        const existing = await findItemByIdempotencyKey(tx, list.familyId, idempotencyKey);
        if (existing) return replayItem(existing, listId);
      }
      await lockEditableList(tx, list.familyId, listId);
      const product = await resolveReferences(tx, list.familyId, input);

      const item = await insertItem(tx, {
        familyId: list.familyId,
        listId,
        productId: product?.id ?? null,
        // An explicit choice wins; otherwise the product's category and unit.
        categoryId:
          input.categoryId !== undefined ? input.categoryId : (product?.categoryId ?? null),
        name: input.name,
        quantity: input.quantity,
        unit: input.unit !== undefined ? input.unit : (product?.defaultUnit ?? null),
        note: input.note,
        createdBy: userId,
        idempotencyKey,
      });
      await touchList(tx, list.familyId, listId);
      // The item's own timestamp starts the collection, so it is included.
      await queueShoppingAdded(tx, {
        familyId: list.familyId,
        listId,
        userId,
        now: item.createdAt,
      });
      await notifyFamily(tx, {
        familyId: list.familyId,
        entity: "shopping_item",
        id: item.id,
        op: "created",
        listId,
      });
      return { item: toItemDto(item), created: true };
    });
  } catch (error) {
    // A concurrent retry with the same key won the race: return its result.
    if (idempotencyKey && isUniqueViolation(error)) {
      const list = await loadListForMember(db, userId, listId);
      const existing = await findItemByIdempotencyKey(db, list.familyId, idempotencyKey);
      if (existing) return replayItem(existing, listId);
    }
    throw error;
  }
}

function replayItem(existing: ShoppingItem, listId: string) {
  if (existing.listId !== listId) throw unprocessable("IDEMPOTENCY_KEY_REUSED");
  return { item: toItemDto(existing), created: false };
}

export async function changeShoppingItem(
  db: Database,
  userId: string,
  itemId: string,
  input: z.infer<typeof updateItemSchema>,
): Promise<ShoppingItemDto> {
  return db.transaction(async (tx) => {
    const item = await loadItemForMember(tx, userId, itemId);
    await lockEditableList(tx, item.familyId, item.listId);
    if (input.status !== undefined && input.status !== item.status && item.status === "PURCHASED") {
      // Undoing a purchase goes through restore, which also cancels the history record.
      throw unprocessable("ITEM_PURCHASED");
    }
    await resolveReferences(tx, item.familyId, { categoryId: input.categoryId });

    const { version, ...patch } = input;
    const updated = await updateItem(tx, {
      familyId: item.familyId,
      itemId,
      version,
      patch,
    });
    if (!updated) throw new AppError("CONFLICT", "Shopping item was changed by someone else");
    // «Купил другое»: the purchase is recorded under what was actually bought,
    // so its price is remembered for that name.
    if (item.status === "PURCHASED" && input.name && input.name !== item.name) {
      await tx
        .update(purchaseRecords)
        .set({ name: input.name })
        .where(
          and(
            eq(purchaseRecords.familyId, item.familyId),
            eq(purchaseRecords.shoppingItemId, item.id),
            isNull(purchaseRecords.cancelledAt),
          ),
        );
    }
    await touchList(tx, item.familyId, item.listId);
    await notifyFamily(tx, {
      familyId: item.familyId,
      entity: "shopping_item",
      id: itemId,
      op: "updated",
      listId: item.listId,
    });
    return toItemDto(updated);
  });
}

export async function removeShoppingItem(db: Database, userId: string, itemId: string) {
  await db.transaction(async (tx) => {
    const item = await loadItemForMember(tx, userId, itemId);
    await lockEditableList(tx, item.familyId, item.listId);
    await softDeleteItem(tx, item.familyId, itemId);
    await touchList(tx, item.familyId, item.listId);
    await notifyFamily(tx, {
      familyId: item.familyId,
      entity: "shopping_item",
      id: itemId,
      op: "deleted",
      listId: item.listId,
    });
  });
}

// Marks an item as purchased and records it in the purchase history.
// Retrying with the same key returns the original result; a purchase never
// creates an expense (finance records are entered manually).
export async function purchaseShoppingItem(
  db: Database,
  userId: string,
  itemId: string,
  idempotencyKey: string,
): Promise<{ item: ShoppingItemDto; alreadyPurchased: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      const found = await loadItemForMember(tx, userId, itemId);
      const familyId = found.familyId;

      const previous = await findPurchaseByKey(tx, familyId, idempotencyKey);
      if (previous) {
        if (previous.shoppingItemId !== itemId) throw unprocessable("IDEMPOTENCY_KEY_REUSED");
        return { item: toItemDto(found), alreadyPurchased: true };
      }

      await lockEditableList(tx, familyId, found.listId);
      const item = await lockItem(tx, familyId, itemId);
      if (!item) throw new AppError("NOT_FOUND", "Shopping item not found");
      // Someone else (or another device) already bought it.
      if (item.status === "PURCHASED") return { item: toItemDto(item), alreadyPurchased: true };
      if (item.status === "CANCELLED") throw unprocessable("ITEM_CANCELLED");

      const purchasedAt = new Date();
      const updated = await updateItem(tx, {
        familyId,
        itemId,
        patch: { status: "PURCHASED", purchasedAt, purchasedBy: userId },
      });
      if (!updated) throw new AppError("NOT_FOUND", "Shopping item not found");
      await insertPurchase(tx, {
        familyId,
        shoppingItemId: itemId,
        name: item.name,
        purchasedBy: userId,
        purchasedAt,
        quantity: item.quantity,
        unit: item.unit,
        idempotencyKey,
      });
      await touchList(tx, familyId, item.listId);
      await logActivity(tx, {
        familyId,
        userId,
        action: "shopping_item.purchased",
        entityId: itemId,
        metadata: { title: item.name },
      });
      await notifyFamily(tx, {
        familyId,
        entity: "shopping_item",
        id: itemId,
        op: "updated",
        listId: item.listId,
      });
      return { item: toItemDto(updated), alreadyPurchased: false };
    });
  } catch (error) {
    // The same key was used concurrently for a different item.
    if (isUniqueViolation(error)) throw new AppError("CONFLICT", "Idempotency key conflict");
    throw error;
  }
}

// Returns a purchased or cancelled item to the list. Idempotent.
export async function restoreShoppingItem(
  db: Database,
  userId: string,
  itemId: string,
): Promise<ShoppingItemDto> {
  return db.transaction(async (tx) => {
    const found = await loadItemForMember(tx, userId, itemId);
    await lockEditableList(tx, found.familyId, found.listId);
    const item = await lockItem(tx, found.familyId, itemId);
    if (!item) throw new AppError("NOT_FOUND", "Shopping item not found");
    if (item.status === "ACTIVE") return toItemDto(item);

    if (item.status === "PURCHASED") {
      // Undoing would leave the stock-in behind; inventory is corrected separately.
      if ((await itemsInInventory(tx, [itemId])).size > 0) {
        throw unprocessable("ALREADY_IN_INVENTORY");
      }
      await cancelActivePurchase(tx, { familyId: item.familyId, itemId, userId });
    }
    const updated = await updateItem(tx, {
      familyId: item.familyId,
      itemId,
      patch: { status: "ACTIVE", purchasedAt: null, purchasedBy: null },
    });
    if (!updated) throw new AppError("NOT_FOUND", "Shopping item not found");
    await touchList(tx, item.familyId, item.listId);
    await notifyFamily(tx, {
      familyId: item.familyId,
      entity: "shopping_item",
      id: itemId,
      op: "updated",
      listId: item.listId,
    });
    return toItemDto(updated);
  });
}

// ---------------------------------------------------------------- search, history, summary

export type SuggestionDto = {
  name: string;
  productId: string | null;
  categoryId: string | null;
  unit: UnitCode | null;
  // The last unit price paid for this name, if any.
  lastPrice: { unitPrice: string; unit: UnitCode | null } | null;
};

// Catalog products first, then names used before in this family.
export async function getItemSuggestions(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query: string,
  limit = 8,
): Promise<SuggestionDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  const normalized = normalizeName(query);
  const [catalog, past, memory] = await Promise.all([
    searchProducts(db, familyId, normalized, limit),
    searchPastItemNames(db, familyId, query.trim(), limit),
    loadPriceMemory(db, familyId),
  ]);
  const lastPrice = (name: string) => memory.get(normalizeName(name)) ?? null;

  const seen = new Set<string>();
  const suggestions: SuggestionDto[] = [];
  for (const product of catalog) {
    seen.add(product.normalizedName);
    suggestions.push({
      name: product.name,
      productId: product.id,
      categoryId: product.categoryId,
      unit: product.defaultUnit as UnitCode | null,
      lastPrice: lastPrice(product.name),
    });
  }
  for (const row of past) {
    const key = normalizeName(row.name);
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      name: row.name,
      productId: null,
      categoryId: row.categoryId,
      unit: row.unit as UnitCode | null,
      lastPrice: lastPrice(row.name),
    });
  }
  return suggestions.slice(0, limit);
}

export type PurchaseHistoryEntryDto = {
  id: string;
  name: string;
  quantity: string | null;
  unit: UnitCode | null;
  purchasedAt: string;
  purchasedByName: string | null;
  listId: string | null;
  listTitle: string | null;
};

const HISTORY_PAGE_SIZE = 50;

export async function getPurchaseHistory(
  db: DbExecutor,
  userId: string,
  familyId: string,
  before?: string,
): Promise<{ entries: PurchaseHistoryEntryDto[]; nextCursor: string | null }> {
  await requireFamilyMembership(db, userId, familyId);
  const cursor = before ? parseCursor(before) : undefined;
  const rows = await listPurchases(db, familyId, { limit: HISTORY_PAGE_SIZE + 1, before: cursor });
  const page = rows.slice(0, HISTORY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    entries: page.map((row) => ({
      ...row,
      quantity: row.quantity === null ? null : normalizeDecimal(row.quantity),
      unit: row.unit as UnitCode | null,
      purchasedAt: row.purchasedAt.toISOString(),
    })),
    nextCursor:
      rows.length > HISTORY_PAGE_SIZE && last
        ? `${last.purchasedAt.toISOString()}_${last.id}`
        : null,
  };
}

function parseCursor(value: string) {
  const separator = value.lastIndexOf("_");
  const purchasedAt = new Date(value.slice(0, separator));
  if (Number.isNaN(purchasedAt.getTime())) {
    throw new AppError("VALIDATION_ERROR", "Invalid cursor");
  }
  return { purchasedAt, id: value.slice(separator + 1) };
}

export async function getActiveItemCount(db: DbExecutor, userId: string, familyId: string) {
  await requireFamilyMembership(db, userId, familyId);
  return countActiveItems(db, familyId);
}
