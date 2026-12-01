import { sql } from "drizzle-orm";
import {
  check,
  date,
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
import type { InventoryMovementType, InventoryOperationType } from "../../../lib/inventory";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { products, purchaseRecords, unitCheck } from "./shopping";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const quantity = (name: string) => numeric(name, { precision: 12, scale: 3 });

// A lot is one batch of a product with its own expiration date. Its balance
// changes only through operations and movements (append-only ledger).
export const inventoryLots = pgTable(
  "inventory_lots",
  {
    id: primaryId(),
    familyId: familyRef(),
    productId: uuid("product_id").notNull(),
    quantityRemaining: quantity("quantity_remaining").notNull(),
    unit: text("unit").notNull(),
    receivedAt: timestamptz("received_at").notNull().defaultNow(),
    // A calendar day; "expiring soon" is computed in the family's time zone.
    expiresOn: date("expires_on", { mode: "string" }),
    note: text("note"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("inventory_lots_family_id_id_unique").on(t.familyId, t.id),
    foreignKey({
      name: "inventory_lots_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("restrict"),
    index("inventory_lots_family_product_expires_idx").on(t.familyId, t.productId, t.expiresOn),
    index("inventory_lots_family_product_received_idx").on(t.familyId, t.productId, t.receivedAt),
    check("inventory_lots_quantity_non_negative", sql`${t.quantityRemaining} >= 0`),
    check("inventory_lots_unit_valid", sql`${unitCheck(t.unit)}`),
    check("inventory_lots_note_length", sql`${t.note} IS NULL OR length(${t.note}) <= 1000`),
    check("inventory_lots_version_positive", sql`${t.version} > 0`),
  ],
);

// One user action (stock-in, consumption, recount, write-off). Owns the
// idempotency key: a FIFO consumption may produce several movements.
export const inventoryOperations = pgTable(
  "inventory_operations",
  {
    id: primaryId(),
    familyId: familyRef(),
    productId: uuid("product_id").notNull(),
    type: text("type").$type<InventoryOperationType>().notNull(),
    // Requested amount (stock-in, consumption) or the counted amount (recount).
    quantity: quantity("quantity").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    // Set when stock-in comes from a purchase.
    purchaseRecordId: uuid("purchase_record_id"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("inventory_operations_family_id_id_unique").on(t.familyId, t.id),
    unique("inventory_operations_family_idempotency_unique").on(t.familyId, t.idempotencyKey),
    foreignKey({
      name: "inventory_operations_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_operations_purchase_fk",
      columns: [t.familyId, t.purchaseRecordId],
      foreignColumns: [purchaseRecords.familyId, purchaseRecords.id],
    }).onDelete("restrict"),
    // A purchase can be added to inventory only once.
    uniqueIndex("inventory_operations_purchase_unique")
      .on(t.purchaseRecordId)
      .where(sql`${t.purchaseRecordId} IS NOT NULL`),
    index("inventory_operations_family_product_created_idx").on(
      t.familyId,
      t.productId,
      t.createdAt.desc(),
    ),
    check(
      "inventory_operations_type_valid",
      sql`${t.type} IN ('STOCK_IN', 'CONSUME', 'ADJUST', 'WRITE_OFF')`,
    ),
    check("inventory_operations_quantity_non_negative", sql`${t.quantity} >= 0`),
  ],
);

// Append-only ledger: the application role cannot update or delete rows.
export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: primaryId(),
    familyId: familyRef(),
    operationId: uuid("operation_id").notNull(),
    lotId: uuid("lot_id").notNull(),
    type: text("type").$type<InventoryMovementType>().notNull(),
    quantityDelta: quantity("quantity_delta").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "inventory_movements_operation_fk",
      columns: [t.familyId, t.operationId],
      foreignColumns: [inventoryOperations.familyId, inventoryOperations.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_movements_lot_fk",
      columns: [t.familyId, t.lotId],
      foreignColumns: [inventoryLots.familyId, inventoryLots.id],
    }).onDelete("restrict"),
    index("inventory_movements_lot_idx").on(t.lotId),
    index("inventory_movements_operation_idx").on(t.operationId),
    check(
      "inventory_movements_type_valid",
      sql`${t.type} IN ('IN', 'OUT', 'ADJUSTMENT', 'EXPIRED')`,
    ),
    check(
      "inventory_movements_delta_sign",
      sql`(${t.type} = 'IN' AND ${t.quantityDelta} > 0)
        OR (${t.type} IN ('OUT', 'EXPIRED') AND ${t.quantityDelta} < 0)
        OR (${t.type} = 'ADJUSTMENT' AND ${t.quantityDelta} <> 0)`,
    ),
  ],
);

export const inventorySettings = pgTable(
  "inventory_settings",
  {
    id: primaryId(),
    familyId: familyRef(),
    productId: uuid("product_id").notNull(),
    minimumQuantity: quantity("minimum_quantity").notNull().default("0"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("inventory_settings_family_product_unique").on(t.familyId, t.productId),
    foreignKey({
      name: "inventory_settings_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("restrict"),
    check("inventory_settings_minimum_non_negative", sql`${t.minimumQuantity} >= 0`),
  ],
);

export type InventoryLot = typeof inventoryLots.$inferSelect;
export type InventoryOperation = typeof inventoryOperations.$inferSelect;
export type InventoryMovement = typeof inventoryMovements.$inferSelect;
export type InventorySetting = typeof inventorySettings.$inferSelect;
