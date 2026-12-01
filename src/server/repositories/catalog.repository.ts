import "server-only";

import { and, asc, eq, ilike, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  productCategories,
  products,
  shoppingItems,
  type Product,
  type ProductCategory,
} from "@/server/db/schema";

import { escapeLike } from "./shopping.repository";

// Data access only; services verify membership and pass the family ID.

export async function listCategories(db: DbExecutor, familyId: string) {
  return db
    .select()
    .from(productCategories)
    .where(and(eq(productCategories.familyId, familyId), isNull(productCategories.deletedAt)))
    .orderBy(asc(productCategories.sortOrder), asc(sql`lower(${productCategories.name})`));
}

export async function findCategoryById(
  db: DbExecutor,
  categoryId: string,
): Promise<ProductCategory | null> {
  const [category] = await db
    .select()
    .from(productCategories)
    .where(and(eq(productCategories.id, categoryId), isNull(productCategories.deletedAt)))
    .limit(1);
  return category ?? null;
}

export async function insertCategory(
  db: DbExecutor,
  input: { familyId: string; name: string; sortOrder: number },
): Promise<ProductCategory> {
  const [category] = await db.insert(productCategories).values(input).returning();
  if (!category) throw new Error("Category insert returned no row");
  return category;
}

export async function updateCategory(
  db: DbExecutor,
  input: { familyId: string; categoryId: string; patch: { name?: string; sortOrder?: number } },
): Promise<ProductCategory | null> {
  const [category] = await db
    .update(productCategories)
    .set(input.patch)
    .where(
      and(
        eq(productCategories.id, input.categoryId),
        eq(productCategories.familyId, input.familyId),
        isNull(productCategories.deletedAt),
      ),
    )
    .returning();
  return category ?? null;
}

// Soft-deletes the category and detaches it from products and open items,
// which then appear under "Без категории".
export async function softDeleteCategory(db: DbExecutor, familyId: string, categoryId: string) {
  const deleted = await db
    .update(productCategories)
    .set({ deletedAt: sql`now()` })
    .where(
      and(
        eq(productCategories.id, categoryId),
        eq(productCategories.familyId, familyId),
        isNull(productCategories.deletedAt),
      ),
    )
    .returning({ id: productCategories.id });
  if (deleted.length === 0) return false;

  await db
    .update(products)
    .set({ categoryId: null })
    .where(and(eq(products.familyId, familyId), eq(products.categoryId, categoryId)));
  await db
    .update(shoppingItems)
    .set({ categoryId: null, version: sql`${shoppingItems.version} + 1` })
    .where(
      and(
        eq(shoppingItems.familyId, familyId),
        eq(shoppingItems.categoryId, categoryId),
        isNull(shoppingItems.deletedAt),
      ),
    );
  return true;
}

export async function nextCategorySortOrder(db: DbExecutor, familyId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`coalesce(max(${productCategories.sortOrder}), -1)::int + 1` })
    .from(productCategories)
    .where(and(eq(productCategories.familyId, familyId), isNull(productCategories.deletedAt)));
  return row?.value ?? 0;
}

export async function listProducts(db: DbExecutor, familyId: string) {
  return db
    .select()
    .from(products)
    .where(and(eq(products.familyId, familyId), isNull(products.deletedAt)))
    .orderBy(asc(products.normalizedName));
}

export async function searchProducts(
  db: DbExecutor,
  familyId: string,
  normalizedQuery: string,
  limit: number,
) {
  return (
    db
      .select()
      .from(products)
      .where(
        and(
          eq(products.familyId, familyId),
          isNull(products.deletedAt),
          ilike(products.normalizedName, `%${escapeLike(normalizedQuery)}%`),
        ),
      )
      // Names starting with the query first, then alphabetical.
      .orderBy(
        sql`${products.normalizedName} NOT LIKE ${`${escapeLike(normalizedQuery)}%`}`,
        asc(products.normalizedName),
      )
      .limit(limit)
  );
}

export async function findProductById(db: DbExecutor, productId: string): Promise<Product | null> {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deletedAt)))
    .limit(1);
  return product ?? null;
}

export type ProductValues = {
  name: string;
  normalizedName: string;
  categoryId: string | null;
  defaultUnit: string | null;
};

export async function insertProduct(
  db: DbExecutor,
  input: ProductValues & { familyId: string },
): Promise<Product> {
  const [product] = await db.insert(products).values(input).returning();
  if (!product) throw new Error("Product insert returned no row");
  return product;
}

export async function updateProduct(
  db: DbExecutor,
  input: { familyId: string; productId: string; patch: Partial<ProductValues> },
): Promise<Product | null> {
  const [product] = await db
    .update(products)
    .set(input.patch)
    .where(
      and(
        eq(products.id, input.productId),
        eq(products.familyId, input.familyId),
        isNull(products.deletedAt),
      ),
    )
    .returning();
  return product ?? null;
}

// Items and history keep their own name snapshot, so a deleted product only
// disappears from the catalog and suggestions.
export async function softDeleteProduct(db: DbExecutor, familyId: string, productId: string) {
  const deleted = await db
    .update(products)
    .set({ deletedAt: sql`now()` })
    .where(
      and(eq(products.id, productId), eq(products.familyId, familyId), isNull(products.deletedAt)),
    )
    .returning({ id: products.id });
  return deleted.length > 0;
}
