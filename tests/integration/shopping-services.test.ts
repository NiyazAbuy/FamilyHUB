import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { purchaseRecords, shoppingItems } from "@/server/db/schema";
import { createCategory, createProduct, removeCategory } from "@/server/services/catalog.service";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  addShoppingItem,
  changeShoppingItem,
  changeShoppingList,
  createShoppingList,
  getActiveItemCount,
  getItemSuggestions,
  getPurchaseHistory,
  getShoppingList,
  getShoppingLists,
  purchaseShoppingItem,
  removeShoppingItem,
  restoreShoppingItem,
} from "@/server/services/shopping.service";
import { applyTemplate, createTemplateFromList } from "@/server/services/templates.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

const defaults = { timezone: "Europe/Moscow", defaultCurrency: "RUB" };

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details).toEqual([{ reason }]);
}

async function familyWithList() {
  const user = await createTestUser(db, "anna");
  const family = await createFamily(db, user.id, { name: "Семья", ...defaults });
  const list = await createShoppingList(db, user.id, family.id, { title: "Продукты" });
  return { user, family, list };
}

async function foreignFamily() {
  const mallory = await createTestUser(db, "mallory");
  const family = await createFamily(db, mallory.id, { name: "Чужая", ...defaults });
  return { mallory, family };
}

const item = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  quantity: "1",
  note: null,
  ...extra,
});

async function purchaseCount(itemId: string) {
  const records = await db
    .select()
    .from(purchaseRecords)
    .where(eq(purchaseRecords.shoppingItemId, itemId));
  return records.length;
}

describe("shopping lists and items", () => {
  it("adds free-text items and lists them with counts", async () => {
    const { user, family, list } = await familyWithList();
    await addShoppingItem(db, user.id, list.id, item("Хлеб"), null);
    await addShoppingItem(db, user.id, list.id, item("Молоко", { quantity: "2", unit: "l" }), null);

    const detail = await getShoppingList(db, user.id, list.id);
    expect(detail.items.map((i) => [i.name, i.quantity, i.unit])).toEqual([
      ["Хлеб", "1", null],
      ["Молоко", "2", "l"],
    ]);
    const [summary] = await getShoppingLists(db, user.id, family.id, "ACTIVE");
    expect(summary).toMatchObject({ activeCount: 2, purchasedCount: 0 });
    expect(await getActiveItemCount(db, user.id, family.id)).toBe(2);
  });

  it("does not create a duplicate when an add request is retried", async () => {
    const { user, list } = await familyWithList();
    const first = await addShoppingItem(db, user.id, list.id, item("Сыр"), "add-key-0001");
    const retry = await addShoppingItem(db, user.id, list.id, item("Сыр"), "add-key-0001");
    expect(first.created).toBe(true);
    expect(retry).toEqual({ item: first.item, created: false });
    expect((await getShoppingList(db, user.id, list.id)).items).toHaveLength(1);
  });

  it("uses the product's category and unit unless chosen explicitly", async () => {
    const { user, family, list } = await familyWithList();
    const dairy = await createCategory(db, user.id, family.id, { name: "Молочное" });
    const milk = await createProduct(db, user.id, family.id, {
      name: "Молоко",
      categoryId: dairy.id,
      defaultUnit: "l",
    });

    const { item: added } = await addShoppingItem(
      db,
      user.id,
      list.id,
      item("Молоко", { productId: milk.id }),
      null,
    );
    expect(added).toMatchObject({ productId: milk.id, categoryId: dairy.id, unit: "l" });
  });

  it("rejects a version conflict instead of overwriting", async () => {
    const { user, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Яйца"), null);
    await changeShoppingItem(db, user.id, added.id, { version: added.version, quantity: "10" });
    await expectAppError(
      changeShoppingItem(db, user.id, added.id, { version: added.version, quantity: "20" }),
      "CONFLICT",
    );
  });

  it("protects archived lists from changes until restored", async () => {
    const { user, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Чай"), null);
    const archived = await changeShoppingList(db, user.id, list.id, {
      version: list.version,
      status: "ARCHIVED",
    });

    await expectAppError(
      addShoppingItem(db, user.id, list.id, item("Кофе"), null),
      "UNPROCESSABLE",
      "LIST_ARCHIVED",
    );
    await expectAppError(
      changeShoppingItem(db, user.id, added.id, { version: added.version, name: "Зелёный чай" }),
      "UNPROCESSABLE",
      "LIST_ARCHIVED",
    );
    await expectAppError(
      purchaseShoppingItem(db, user.id, added.id, "buy-key-0001"),
      "UNPROCESSABLE",
      "LIST_ARCHIVED",
    );
    await expectAppError(
      removeShoppingItem(db, user.id, added.id),
      "UNPROCESSABLE",
      "LIST_ARCHIVED",
    );
    await expectAppError(
      changeShoppingList(db, user.id, list.id, { version: archived.version, title: "Новое" }),
      "UNPROCESSABLE",
      "LIST_ARCHIVED",
    );

    const restored = await changeShoppingList(db, user.id, list.id, {
      version: archived.version,
      status: "ACTIVE",
    });
    expect(restored.status).toBe("ACTIVE");
    await addShoppingItem(db, user.id, list.id, item("Кофе"), null);
  });
});

describe("purchases", () => {
  it("marks an item purchased once, even when the request is retried", async () => {
    const { user, family, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Масло"), null);

    const first = await purchaseShoppingItem(db, user.id, added.id, "buy-key-0001");
    const retry = await purchaseShoppingItem(db, user.id, added.id, "buy-key-0001");
    expect(first).toMatchObject({ alreadyPurchased: false, item: { status: "PURCHASED" } });
    expect(retry.alreadyPurchased).toBe(true);
    expect(await purchaseCount(added.id)).toBe(1);
    expect((await getPurchaseHistory(db, user.id, family.id)).entries).toMatchObject([
      { name: "Масло", purchasedByName: "anna", listTitle: "Продукты" },
    ]);
  });

  it("handles two members buying the same item at the same time", async () => {
    const { user, family, list } = await familyWithList();
    const invite = await createFamilyInvitation(db, user.id, family.id, { expiresInHours: 72 });
    const bob = await createTestUser(db, "bob");
    await acceptFamilyInvitation(db, bob.id, invite.token);
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Сахар"), null);

    const results = await Promise.all([
      purchaseShoppingItem(db, user.id, added.id, "buy-key-anna"),
      purchaseShoppingItem(db, bob.id, added.id, "buy-key-bob1"),
    ]);
    expect(results.map((r) => r.alreadyPurchased).sort()).toEqual([false, true]);
    expect(await purchaseCount(added.id)).toBe(1);
  });

  it("returns a purchased item to the list and hides it from history", async () => {
    const { user, family, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Рис"), null);
    await purchaseShoppingItem(db, user.id, added.id, "buy-key-0001");

    const restored = await restoreShoppingItem(db, user.id, added.id);
    expect(restored).toMatchObject({ status: "ACTIVE", purchasedAt: null });
    expect((await getPurchaseHistory(db, user.id, family.id)).entries).toEqual([]);

    // Buying again works with a new key and keeps one effective record.
    await purchaseShoppingItem(db, user.id, added.id, "buy-key-0002");
    expect((await getPurchaseHistory(db, user.id, family.id)).entries).toHaveLength(1);
  });

  it("refuses to buy a cancelled item", async () => {
    const { user, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Торт"), null);
    await changeShoppingItem(db, user.id, added.id, {
      version: added.version,
      status: "CANCELLED",
    });
    await expectAppError(
      purchaseShoppingItem(db, user.id, added.id, "buy-key-0001"),
      "UNPROCESSABLE",
      "ITEM_CANCELLED",
    );
  });
});

describe("isolation between families", () => {
  it("returns NOT_FOUND for another family's lists, items, and templates", async () => {
    const { user, list } = await familyWithList();
    const { item: added } = await addShoppingItem(db, user.id, list.id, item("Хлеб"), null);
    const { mallory, family: malloryFamily } = await foreignFamily();
    const malloryList = await createShoppingList(db, mallory.id, malloryFamily.id, {
      title: "Моё",
    });

    await expectAppError(getShoppingList(db, mallory.id, list.id), "NOT_FOUND");
    await expectAppError(
      addShoppingItem(db, mallory.id, list.id, item("Взлом"), null),
      "NOT_FOUND",
    );
    await expectAppError(
      changeShoppingItem(db, mallory.id, added.id, { version: 1, name: "Взлом" }),
      "NOT_FOUND",
    );
    await expectAppError(
      purchaseShoppingItem(db, mallory.id, added.id, "buy-key-mall"),
      "NOT_FOUND",
    );
    await expectAppError(removeShoppingItem(db, mallory.id, added.id), "NOT_FOUND");

    // Applying one's own template to someone else's list is also denied.
    await addShoppingItem(db, mallory.id, malloryList.id, item("Своё"), null);
    const template = await createTemplateFromList(db, mallory.id, malloryFamily.id, {
      name: "Шаблон",
      fromListId: malloryList.id,
    });
    await expectAppError(
      applyTemplate(db, mallory.id, template.id, { listId: list.id }, "apply-key-01"),
      "NOT_FOUND",
    );
    await expectAppError(
      createTemplateFromList(db, mallory.id, malloryFamily.id, { name: "x", fromListId: list.id }),
      "NOT_FOUND",
    );
  });

  it("rejects a product from another family", async () => {
    const { user, list } = await familyWithList();
    const { mallory, family: malloryFamily } = await foreignFamily();
    const foreign = await createProduct(db, mallory.id, malloryFamily.id, { name: "Чужой" });
    await expectAppError(
      addShoppingItem(db, user.id, list.id, item("Чужой", { productId: foreign.id }), null),
      "UNPROCESSABLE",
      "PRODUCT_NOT_FOUND",
    );
  });

  it("enforces same-family references in the database itself", async () => {
    const { list } = await familyWithList();
    const { mallory, family: malloryFamily } = await foreignFamily();
    await expect(
      db.insert(shoppingItems).values({
        familyId: malloryFamily.id,
        listId: list.id,
        name: "Взлом",
        createdBy: mallory.id,
      }),
    ).rejects.toThrow();
  });
});

describe("templates, catalog, and suggestions", () => {
  it("applies a template once per request key", async () => {
    const { user, family, list } = await familyWithList();
    await addShoppingItem(db, user.id, list.id, item("Хлеб"), null);
    await addShoppingItem(db, user.id, list.id, item("Молоко", { quantity: "2", unit: "l" }), null);
    const template = await createTemplateFromList(db, user.id, family.id, {
      name: "Неделя",
      fromListId: list.id,
    });
    expect(template.itemCount).toBe(2);

    const target = await createShoppingList(db, user.id, family.id, { title: "Новый" });
    const apply = () =>
      applyTemplate(db, user.id, template.id, { listId: target.id }, "apply-key-01");
    expect(await apply()).toEqual({ added: 2 });
    expect(await apply()).toEqual({ added: 0 });
    expect((await getShoppingList(db, user.id, target.id)).items).toHaveLength(2);
  });

  it("detaches a deleted category from products and items", async () => {
    const { user, family, list } = await familyWithList();
    const category = await createCategory(db, user.id, family.id, { name: "Бакалея" });
    const { item: added } = await addShoppingItem(
      db,
      user.id,
      list.id,
      item("Гречка", { categoryId: category.id }),
      null,
    );
    await removeCategory(db, user.id, category.id);
    const [reloaded] = (await getShoppingList(db, user.id, list.id)).items;
    expect(reloaded).toMatchObject({ id: added.id, categoryId: null });
  });

  it("rejects duplicate catalog names regardless of case and «ё»", async () => {
    const { user, family } = await familyWithList();
    await createProduct(db, user.id, family.id, { name: "Свёкла" });
    await expectAppError(
      createProduct(db, user.id, family.id, { name: "свекла" }),
      "CONFLICT",
      "DUPLICATE_NAME",
    );
    await createCategory(db, user.id, family.id, { name: "Овощи" });
    await expectAppError(
      createCategory(db, user.id, family.id, { name: "ОВОЩИ" }),
      "CONFLICT",
      "DUPLICATE_NAME",
    );
  });

  it("suggests catalog products first, then earlier item names", async () => {
    const { user, family, list } = await familyWithList();
    await createProduct(db, user.id, family.id, { name: "Молоко", defaultUnit: "l" });
    await addShoppingItem(db, user.id, list.id, item("Молоко"), null);
    await addShoppingItem(db, user.id, list.id, item("Молочный коктейль"), null);
    await addShoppingItem(db, user.id, list.id, item("100% сок"), null);

    const suggestions = await getItemSuggestions(db, user.id, family.id, "мол");
    expect(suggestions.map((s) => [s.name, s.productId !== null])).toEqual([
      ["Молоко", true],
      ["Молочный коктейль", false],
    ]);
    // LIKE wildcards in the query are treated literally.
    expect((await getItemSuggestions(db, user.id, family.id, "%")).map((s) => s.name)).toEqual([
      "100% сок",
    ]);
  });
});
