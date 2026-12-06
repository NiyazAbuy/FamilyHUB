import { sql } from "drizzle-orm";
import {
  char,
  check,
  customType,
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

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export type WishStatus = "ACTIVE" | "RECEIVED";

// A member's own wishlist (`owner_user_id`) or one kept by the family for
// someone without an account, such as a child (`person_name`).
export const wishlists = pgTable(
  "wishlists",
  {
    id: primaryId(),
    familyId: familyRef(),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "restrict" }),
    personName: text("person_name"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("wishlists_family_id_id_unique").on(t.familyId, t.id),
    uniqueIndex("wishlists_member_active_unique")
      .on(t.familyId, t.ownerUserId)
      .where(sql`${t.ownerUserId} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    uniqueIndex("wishlists_person_active_unique")
      .on(t.familyId, sql`lower(${t.personName})`)
      .where(sql`${t.personName} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    check(
      "wishlists_owner_xor_person",
      sql`(${t.ownerUserId} IS NULL) <> (${t.personName} IS NULL)`,
    ),
    check(
      "wishlists_person_name_valid",
      sql`${t.personName} IS NULL OR (btrim(${t.personName}) <> '' AND length(${t.personName}) <= 60)`,
    ),
    check("wishlists_version_positive", sql`${t.version} > 0`),
  ],
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: primaryId(),
    familyId: familyRef(),
    wishlistId: uuid("wishlist_id").notNull(),
    title: text("title").notNull(),
    price: numeric("price", { precision: 12, scale: 2 }),
    currency: char("currency", { length: 3 }),
    url: text("url"),
    comment: text("comment"),
    status: text("status").$type<WishStatus>().notNull().default("ACTIVE"),
    receivedAt: timestamptz("received_at"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("wishlist_items_family_id_id_unique").on(t.familyId, t.id),
    foreignKey({
      name: "wishlist_items_list_fk",
      columns: [t.familyId, t.wishlistId],
      foreignColumns: [wishlists.familyId, wishlists.id],
    }).onDelete("restrict"),
    index("wishlist_items_list_idx")
      .on(t.wishlistId, t.status, t.createdAt.desc())
      .where(sql`${t.deletedAt} IS NULL`),
    check("wishlist_items_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`),
    check("wishlist_items_price_valid", sql`${t.price} IS NULL OR ${t.price} >= 0`),
    check(
      "wishlist_items_currency_with_price",
      sql`(${t.price} IS NULL) = (${t.currency} IS NULL) AND (${t.currency} IS NULL OR ${t.currency} ~ '^[A-Z]{3}$')`,
    ),
    check(
      "wishlist_items_url_valid",
      sql`${t.url} IS NULL OR (length(${t.url}) <= 2000 AND ${t.url} ~ '^https?://')`,
    ),
    check(
      "wishlist_items_comment_length",
      sql`${t.comment} IS NULL OR length(${t.comment}) <= 1000`,
    ),
    check("wishlist_items_status_valid", sql`${t.status} IN ('ACTIVE', 'RECEIVED')`),
    check("wishlist_items_version_positive", sql`${t.version} > 0`),
  ],
);

// One photo per wish, re-encoded to WebP by the server. Kept apart from the
// items so list queries never read image bytes. `image_id` changes on every
// replacement and is part of the image URL (cache busting).
export const wishlistItemImages = pgTable(
  "wishlist_item_images",
  {
    itemId: uuid("item_id").primaryKey(),
    familyId: familyRef(),
    imageId: uuid("image_id").notNull(),
    full: bytea("full").notNull(),
    thumb: bytea("thumb").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    fullBytes: integer("full_bytes").notNull(),
    thumbBytes: integer("thumb_bytes").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "wishlist_item_images_item_fk",
      columns: [t.familyId, t.itemId],
      foreignColumns: [wishlistItems.familyId, wishlistItems.id],
    }).onDelete("cascade"),
    check(
      "wishlist_item_images_size_valid",
      sql`${t.width} > 0 AND ${t.height} > 0 AND ${t.fullBytes} > 0 AND ${t.thumbBytes} > 0`,
    ),
  ],
);

// «Я подарю»: who will give the wish. Never shown to the owner of a member's
// list; kept in its own table so owner-facing queries cannot select it by
// accident.
export const wishlistReservations = pgTable(
  "wishlist_reservations",
  {
    itemId: uuid("item_id").primaryKey(),
    familyId: familyRef(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "wishlist_reservations_item_fk",
      columns: [t.familyId, t.itemId],
      foreignColumns: [wishlistItems.familyId, wishlistItems.id],
    }).onDelete("cascade"),
  ],
);

export type Wishlist = typeof wishlists.$inferSelect;
export type WishlistItem = typeof wishlistItems.$inferSelect;
