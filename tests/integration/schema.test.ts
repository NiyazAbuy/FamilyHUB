import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  families,
  productBarcodes,
  products,
  users,
  wishlistItemImages,
  wishlistItems,
  wishlistReservations,
  wishlists,
} from "@/server/db/schema";
import { createFamilyWithCreator } from "@/server/repositories/families.repository";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db, appClient } = setupTestDatabase();

describe("migrations", () => {
  it("create all tables in an empty database", async () => {
    const rows = await appClient<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' ORDER BY table_name`;

    expect(rows.map((row) => row.table_name)).toEqual([
      "activity_logs",
      "budgets",
      "event_exceptions",
      "event_participants",
      "event_reminders",
      "events",
      "expense_categories",
      "expenses",
      "families",
      "family_invitations",
      "family_members",
      "inventory_lots",
      "inventory_movements",
      "inventory_operations",
      "inventory_settings",
      "note_tags",
      "notes",
      "notification_deliveries",
      "notification_outbox",
      "notification_preferences",
      "notifications",
      "product_barcodes",
      "product_categories",
      "products",
      "purchase_records",
      "push_subscriptions",
      "reminders",
      "service_heartbeats",
      "shopping_items",
      "shopping_lists",
      "shopping_template_items",
      "shopping_templates",
      "task_assignees",
      "task_checklist_items",
      "task_comments",
      "task_recurrences",
      "task_reminder_snoozes",
      "tasks",
      "telegram_connections",
      "telegram_link_tokens",
      "telegram_updates",
      "user_sessions",
      "user_settings",
      "users",
      "wishlist_item_images",
      "wishlist_items",
      "wishlist_reservations",
      "wishlists",
    ]);
  });

  it("generate time-ordered uuidv7 primary keys", async () => {
    const first = await createTestUser(db, "first");
    const second = await createTestUser(db, "second");

    expect(first.id[14]).toBe("7");
    expect(second.id > first.id).toBe(true);
  });

  it("maintain updated_at through the trigger", async () => {
    const user = await createTestUser(db);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const [updated] = await db
      .update(users)
      .set({ username: "changed" })
      .where(eq(users.id, user.id))
      .returning();

    expect(updated?.updatedAt.getTime()).toBeGreaterThan(user.updatedAt.getTime());
  });
});

describe("application database role", () => {
  it("cannot create or drop tables", async () => {
    await expect(appClient`CREATE TABLE intruder (id int)`).rejects.toThrow(/permission denied/);
    await expect(appClient`DROP TABLE users`).rejects.toThrow(/must be owner/);
  });

  it("cannot alter existing tables", async () => {
    await expect(appClient`ALTER TABLE users ADD COLUMN extra text`).rejects.toThrow(
      /must be owner/,
    );
  });

  it("is not a superuser and cannot manage roles, databases or triggers", async () => {
    const [role] = await appClient<
      { rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean }[]
    >`SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(role).toEqual({
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolbypassrls: false,
    });
    await expect(appClient`CREATE ROLE intruder`).rejects.toThrow(/permission denied/);
    await expect(appClient`ALTER TABLE users DISABLE TRIGGER ALL`).rejects.toThrow(/must be owner/);
  });

  it("cannot rewrite the migration history", async () => {
    await expect(appClient`DELETE FROM drizzle.__drizzle_migrations`).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("integrity constraints", () => {
  it("reject an invalid currency code", async () => {
    const user = await createTestUser(db);

    await expect(
      db.insert(families).values({ name: "Семья", defaultCurrency: "rub", createdBy: user.id }),
    ).rejects.toThrow();
  });

  it("reject a blank family name", async () => {
    const user = await createTestUser(db);

    await expect(
      createFamilyWithCreator(db, {
        name: "   ",
        timezone: "Europe/Moscow",
        defaultCurrency: "RUB",
        createdBy: user.id,
      }),
    ).rejects.toThrow();
  });
});

describe("wishlist constraints", () => {
  async function familyWithMember() {
    const user = await createTestUser(db);
    const family = await createFamilyWithCreator(db, {
      name: "Семья",
      timezone: "Europe/Moscow",
      defaultCurrency: "RUB",
      createdBy: user.id,
    });
    return { user, family };
  }

  it("require exactly one of a member owner and a person name", async () => {
    const { user, family } = await familyWithMember();
    const base = { familyId: family.id, createdBy: user.id };

    await expect(
      db.insert(wishlists).values({ ...base, ownerUserId: user.id, personName: "Сын" }),
    ).rejects.toThrow();
    await expect(db.insert(wishlists).values(base)).rejects.toThrow();
  });

  it("keep one active list per member and per person name", async () => {
    const { user, family } = await familyWithMember();
    const base = { familyId: family.id, createdBy: user.id };
    await db.insert(wishlists).values({ ...base, ownerUserId: user.id });
    await db.insert(wishlists).values({ ...base, personName: "Сын" });

    await expect(db.insert(wishlists).values({ ...base, ownerUserId: user.id })).rejects.toThrow();
    await expect(db.insert(wishlists).values({ ...base, personName: "сын" })).rejects.toThrow();
  });

  it("store one photo per wish and drop photo and reservation with the wish", async () => {
    const { user, family } = await familyWithMember();
    const [list] = await db
      .insert(wishlists)
      .values({ familyId: family.id, createdBy: user.id, personName: "Сын" })
      .returning();
    const [item] = await db
      .insert(wishlistItems)
      .values({ familyId: family.id, wishlistId: list!.id, title: "Мяч", createdBy: user.id })
      .returning();
    const image = {
      itemId: item!.id,
      familyId: family.id,
      imageId: crypto.randomUUID(),
      full: Buffer.from([1, 2, 3]),
      thumb: Buffer.from([1]),
      width: 10,
      height: 10,
      fullBytes: 3,
      thumbBytes: 1,
      createdBy: user.id,
    };
    await db.insert(wishlistItemImages).values(image);
    await db
      .insert(wishlistReservations)
      .values({ itemId: item!.id, familyId: family.id, userId: user.id });

    await expect(
      db.insert(wishlistItemImages).values({ ...image, imageId: crypto.randomUUID() }),
    ).rejects.toThrow();

    await db.delete(wishlistItems).where(eq(wishlistItems.id, item!.id));
    expect(await db.select().from(wishlistItemImages)).toHaveLength(0);
    expect(await db.select().from(wishlistReservations)).toHaveLength(0);
  });

  it("reject a price without a currency and a negative price", async () => {
    const { user, family } = await familyWithMember();
    const [list] = await db
      .insert(wishlists)
      .values({ familyId: family.id, createdBy: user.id, ownerUserId: user.id })
      .returning();
    const base = { familyId: family.id, wishlistId: list!.id, title: "Книга", createdBy: user.id };

    await expect(db.insert(wishlistItems).values({ ...base, price: "500" })).rejects.toThrow();
    await expect(
      db.insert(wishlistItems).values({ ...base, price: "-1", currency: "RUB" }),
    ).rejects.toThrow();
  });
});

describe("product barcode constraints", () => {
  async function productOf(name: string) {
    const user = await createTestUser(db);
    const family = await createFamilyWithCreator(db, {
      name: "Семья",
      timezone: "Europe/Moscow",
      defaultCurrency: "RUB",
      createdBy: user.id,
    });
    const [product] = await db
      .insert(products)
      .values({ familyId: family.id, name, normalizedName: name.toLowerCase() })
      .returning();
    return { user, family, product: product! };
  }

  it("keep one product per code in a family and allow the code in other families", async () => {
    const first = await productOf("Молоко");
    const second = await productOf("Молоко");
    const code = "4601234567890";
    await db.insert(productBarcodes).values({
      familyId: first.family.id,
      productId: first.product.id,
      code,
      createdBy: first.user.id,
    });

    await expect(
      db.insert(productBarcodes).values({
        familyId: first.family.id,
        productId: first.product.id,
        code,
        createdBy: first.user.id,
      }),
    ).rejects.toThrow();
    await db.insert(productBarcodes).values({
      familyId: second.family.id,
      productId: second.product.id,
      code,
      createdBy: second.user.id,
    });
  });

  it("accept digits only", async () => {
    const { user, family, product } = await productOf("Хлеб");
    await expect(
      db
        .insert(productBarcodes)
        .values({
          familyId: family.id,
          productId: product.id,
          code: "46ABC67890",
          createdBy: user.id,
        }),
    ).rejects.toThrow();
    await expect(
      db
        .insert(productBarcodes)
        .values({
          familyId: family.id,
          productId: product.id,
          code: "123456789012345",
          createdBy: user.id,
        }),
    ).rejects.toThrow();
  });
});
