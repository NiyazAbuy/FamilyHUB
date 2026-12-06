import { sql } from "drizzle-orm";
import {
  char,
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Relative import: drizzle-kit loads this file without the `@/` path alias.
import type { ShoppingItemStatus, ShoppingListStatus } from "../../../lib/shopping";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { expenses } from "./finance";
import { users } from "./users";

export const unitCheck = (column: unknown) =>
  sql`${column} IS NULL OR ${column} IN ('pcs', 'kg', 'g', 'l', 'ml', 'pack')`;

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const quantity = (name = "quantity") => numeric(name, { precision: 12, scale: 3 });

// Every family-owned table exposes UNIQUE (family_id, id) so children can use
// composite foreign keys: the database itself rejects cross-family references.

export const productCategories = pgTable(
  "product_categories",
  {
    id: primaryId(),
    familyId: familyRef(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("product_categories_family_id_id_unique").on(t.familyId, t.id),
    uniqueIndex("product_categories_family_name_active_unique")
      .on(t.familyId, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} IS NULL`),
    check("product_categories_name_valid", sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 60`),
  ],
);

export const products = pgTable(
  "products",
  {
    id: primaryId(),
    familyId: familyRef(),
    name: text("name").notNull(),
    // Lower-cased, trimmed, whitespace-collapsed name used for search and uniqueness.
    normalizedName: text("normalized_name").notNull(),
    categoryId: uuid("category_id"),
    defaultUnit: text("default_unit"),
    // Unit of all inventory lots of this product; fixed by the first stock-in.
    stockUnit: text("stock_unit"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("products_family_id_id_unique").on(t.familyId, t.id),
    foreignKey({
      name: "products_category_fk",
      columns: [t.familyId, t.categoryId],
      foreignColumns: [productCategories.familyId, productCategories.id],
    }).onDelete("restrict"),
    uniqueIndex("products_family_normalized_name_active_unique")
      .on(t.familyId, t.normalizedName)
      .where(sql`${t.deletedAt} IS NULL`),
    check("products_name_valid", sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 200`),
    check("products_default_unit_valid", unitCheck(t.defaultUnit)),
    check("products_stock_unit_valid", unitCheck(t.stockUnit)),
  ],
);

export const shoppingLists = pgTable(
  "shopping_lists",
  {
    id: primaryId(),
    familyId: familyRef(),
    title: text("title").notNull(),
    status: text("status").$type<ShoppingListStatus>().notNull().default("ACTIVE"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("shopping_lists_family_id_id_unique").on(t.familyId, t.id),
    index("shopping_lists_family_status_updated_idx").on(t.familyId, t.status, t.updatedAt.desc()),
    check("shopping_lists_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 100`),
    check("shopping_lists_status_valid", sql`${t.status} IN ('ACTIVE', 'ARCHIVED')`),
    check("shopping_lists_version_positive", sql`${t.version} > 0`),
  ],
);

export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: primaryId(),
    familyId: familyRef(),
    listId: uuid("list_id").notNull(),
    productId: uuid("product_id"),
    categoryId: uuid("category_id"),
    name: text("name").notNull(),
    quantity: quantity().notNull().default("1"),
    unit: text("unit"),
    note: text("note"),
    status: text("status").$type<ShoppingItemStatus>().notNull().default("ACTIVE"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    purchasedBy: uuid("purchased_by").references(() => users.id, { onDelete: "restrict" }),
    purchasedAt: timestamptz("purchased_at"),
    version: integer("version").notNull().default(1),
    // Client-generated key that makes item creation safe to retry.
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("shopping_items_family_id_id_unique").on(t.familyId, t.id),
    unique("shopping_items_family_idempotency_unique").on(t.familyId, t.idempotencyKey),
    foreignKey({
      name: "shopping_items_list_fk",
      columns: [t.familyId, t.listId],
      foreignColumns: [shoppingLists.familyId, shoppingLists.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shopping_items_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shopping_items_category_fk",
      columns: [t.familyId, t.categoryId],
      foreignColumns: [productCategories.familyId, productCategories.id],
    }).onDelete("restrict"),
    index("shopping_items_list_status_created_idx").on(t.listId, t.status, t.createdAt),
    index("shopping_items_family_created_idx").on(t.familyId, t.createdAt.desc()),
    check("shopping_items_name_valid", sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 200`),
    check("shopping_items_note_length", sql`${t.note} IS NULL OR length(${t.note}) <= 1000`),
    check("shopping_items_quantity_positive", sql`${t.quantity} > 0`),
    check("shopping_items_unit_valid", unitCheck(t.unit)),
    check("shopping_items_status_valid", sql`${t.status} IN ('ACTIVE', 'PURCHASED', 'CANCELLED')`),
    check(
      "shopping_items_purchase_consistent",
      sql`(${t.status} = 'PURCHASED') = (${t.purchasedAt} IS NOT NULL AND ${t.purchasedBy} IS NOT NULL)`,
    ),
    check("shopping_items_version_positive", sql`${t.version} > 0`),
  ],
);

export const shoppingTemplates = pgTable(
  "shopping_templates",
  {
    id: primaryId(),
    familyId: familyRef(),
    name: text("name").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("shopping_templates_family_id_id_unique").on(t.familyId, t.id),
    index("shopping_templates_family_idx").on(t.familyId),
    check(
      "shopping_templates_name_valid",
      sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 100`,
    ),
  ],
);

export const shoppingTemplateItems = pgTable(
  "shopping_template_items",
  {
    id: primaryId(),
    familyId: familyRef(),
    templateId: uuid("template_id").notNull(),
    productId: uuid("product_id"),
    categoryId: uuid("category_id"),
    name: text("name").notNull(),
    quantity: quantity().notNull().default("1"),
    unit: text("unit"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "shopping_template_items_template_fk",
      columns: [t.familyId, t.templateId],
      foreignColumns: [shoppingTemplates.familyId, shoppingTemplates.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "shopping_template_items_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "shopping_template_items_category_fk",
      columns: [t.familyId, t.categoryId],
      foreignColumns: [productCategories.familyId, productCategories.id],
    }).onDelete("restrict"),
    index("shopping_template_items_template_idx").on(t.templateId, t.sortOrder),
    check(
      "shopping_template_items_name_valid",
      sql`btrim(${t.name}) <> '' AND length(${t.name}) <= 200`,
    ),
    check("shopping_template_items_quantity_positive", sql`${t.quantity} > 0`),
    check("shopping_template_items_unit_valid", unitCheck(t.unit)),
  ],
);

// Purchase history. Never creates an expense (finance records are manual).
export const purchaseRecords = pgTable(
  "purchase_records",
  {
    id: primaryId(),
    familyId: familyRef(),
    shoppingItemId: uuid("shopping_item_id"),
    // Snapshot of what was bought, so history survives later item edits.
    name: text("name").notNull(),
    purchasedBy: uuid("purchased_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    purchasedAt: timestamptz("purchased_at").notNull(),
    quantity: quantity(),
    unit: text("unit"),
    // Optional informational metadata only.
    totalPrice: numeric("total_price", { precision: 14, scale: 2 }),
    currency: char("currency", { length: 3 }),
    idempotencyKey: text("idempotency_key").notNull(),
    // Set when a purchase is undone ("returned to the list").
    cancelledAt: timestamptz("cancelled_at"),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "restrict" }),
    // The expense this purchase was recorded in («Записать покупку»).
    expenseId: uuid("expense_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("purchase_records_family_id_id_unique").on(t.familyId, t.id),
    unique("purchase_records_family_idempotency_unique").on(t.familyId, t.idempotencyKey),
    foreignKey({
      name: "purchase_records_item_fk",
      columns: [t.familyId, t.shoppingItemId],
      foreignColumns: [shoppingItems.familyId, shoppingItems.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_records_expense_fk",
      columns: [t.familyId, t.expenseId],
      foreignColumns: [expenses.familyId, expenses.id],
    }).onDelete("restrict"),
    index("purchase_records_expense_idx").on(t.expenseId),
    // At most one effective purchase per shopping item.
    uniqueIndex("purchase_records_item_active_unique")
      .on(t.shoppingItemId)
      .where(sql`${t.cancelledAt} IS NULL`),
    index("purchase_records_family_purchased_idx").on(t.familyId, t.purchasedAt.desc()),
    check("purchase_records_quantity_positive", sql`${t.quantity} IS NULL OR ${t.quantity} > 0`),
    check("purchase_records_unit_valid", unitCheck(t.unit)),
    check(
      "purchase_records_price_non_negative",
      sql`${t.totalPrice} IS NULL OR ${t.totalPrice} >= 0`,
    ),
    check(
      "purchase_records_cancellation_consistent",
      sql`(${t.cancelledAt} IS NULL) = (${t.cancelledBy} IS NULL)`,
    ),
  ],
);

export type ProductCategory = typeof productCategories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ShoppingList = typeof shoppingLists.$inferSelect;
export type ShoppingItem = typeof shoppingItems.$inferSelect;
export type ShoppingTemplate = typeof shoppingTemplates.$inferSelect;
export type ShoppingTemplateItem = typeof shoppingTemplateItems.$inferSelect;
export type PurchaseRecord = typeof purchaseRecords.$inferSelect;
