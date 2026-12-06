import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { createdAt, primaryId, updatedAt } from "./columns";
import { families } from "./families";
import { products } from "./shopping";
import { users } from "./users";

// Barcodes the family has scanned, each pointing at one catalog product.
// A product may have several (different brands of «Молоко»).
export const productBarcodes = pgTable(
  "product_barcodes",
  {
    id: primaryId(),
    familyId: uuid("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "restrict" }),
    productId: uuid("product_id").notNull(),
    code: text("code").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: "product_barcodes_product_fk",
      columns: [t.familyId, t.productId],
      foreignColumns: [products.familyId, products.id],
    }).onDelete("cascade"),
    uniqueIndex("product_barcodes_family_code_unique").on(t.familyId, t.code),
    index("product_barcodes_family_product_idx").on(t.familyId, t.productId),
    check("product_barcodes_code_valid", sql`${t.code} ~ '^[0-9]{6,14}$'`),
  ],
);

export type ProductBarcode = typeof productBarcodes.$inferSelect;
