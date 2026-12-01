import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import {
  CATEGORY_NAME_MAX,
  ITEM_NAME_MAX,
  normalizeName,
  unitSchema,
  type UnitCode,
} from "@/lib/shopping";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import type { Product, ProductCategory } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import {
  findCategoryById,
  findProductById,
  insertCategory,
  insertProduct,
  listCategories,
  listProducts,
  nextCategorySortOrder,
  softDeleteCategory,
  softDeleteProduct,
  updateCategory,
  updateProduct,
} from "@/server/repositories/catalog.repository";
import { findActiveCategory } from "@/server/repositories/shopping.repository";

import { requireFamilyMembership } from "./families.service";

const categoryNameSchema = z.string().trim().min(1).max(CATEGORY_NAME_MAX);
const productNameSchema = z.string().trim().min(1).max(ITEM_NAME_MAX);

export const createCategorySchema = z.object({ name: categoryNameSchema }).strict();
export const updateCategorySchema = z
  .object({ name: categoryNameSchema.optional(), sortOrder: z.number().int().min(0).optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update" });

export const createProductSchema = z
  .object({
    name: productNameSchema,
    categoryId: uuidSchema.nullish(),
    defaultUnit: unitSchema.nullish(),
  })
  .strict();
export const updateProductSchema = z
  .object({
    name: productNameSchema.optional(),
    categoryId: uuidSchema.nullable().optional(),
    defaultUnit: unitSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update" });

export type CategoryDto = { id: string; name: string; sortOrder: number };
export type ProductDto = {
  id: string;
  name: string;
  categoryId: string | null;
  defaultUnit: UnitCode | null;
};

const toCategoryDto = (category: ProductCategory): CategoryDto => ({
  id: category.id,
  name: category.name,
  sortOrder: category.sortOrder,
});

const toProductDto = (product: Product): ProductDto => ({
  id: product.id,
  name: product.name,
  categoryId: product.categoryId,
  defaultUnit: product.defaultUnit as UnitCode | null,
});

function duplicateName(): AppError {
  return new AppError("CONFLICT", "Name already exists", {
    details: [{ reason: "DUPLICATE_NAME" }],
  });
}

async function withDuplicateCheck<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateName();
    throw error;
  }
}

async function requireCategoryInFamily(db: DbExecutor, familyId: string, categoryId: string) {
  if (!(await findActiveCategory(db, familyId, categoryId))) {
    throw new AppError("UNPROCESSABLE", "CATEGORY_NOT_FOUND", {
      details: [{ reason: "CATEGORY_NOT_FOUND" }],
    });
  }
}

// ---------------------------------------------------------------- categories

export async function getCategories(db: DbExecutor, userId: string, familyId: string) {
  await requireFamilyMembership(db, userId, familyId);
  return (await listCategories(db, familyId)).map(toCategoryDto);
}

export async function createCategory(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createCategorySchema>,
): Promise<CategoryDto> {
  return withDuplicateCheck(() =>
    db.transaction(async (tx) => {
      await requireFamilyMembership(tx, userId, familyId);
      const sortOrder = await nextCategorySortOrder(tx, familyId);
      const category = await insertCategory(tx, { familyId, name: input.name, sortOrder });
      await notifyFamily(tx, {
        familyId,
        entity: "product_category",
        id: category.id,
        op: "created",
      });
      return toCategoryDto(category);
    }),
  );
}

async function loadCategoryForMember(db: DbExecutor, userId: string, categoryId: string) {
  const category = await findCategoryById(db, categoryId);
  if (!category) throw new AppError("NOT_FOUND", "Category not found");
  await requireFamilyMembership(db, userId, category.familyId);
  return category;
}

export async function changeCategory(
  db: Database,
  userId: string,
  categoryId: string,
  input: z.infer<typeof updateCategorySchema>,
): Promise<CategoryDto> {
  return withDuplicateCheck(() =>
    db.transaction(async (tx) => {
      const category = await loadCategoryForMember(tx, userId, categoryId);
      const updated = await updateCategory(tx, {
        familyId: category.familyId,
        categoryId,
        patch: input,
      });
      if (!updated) throw new AppError("NOT_FOUND", "Category not found");
      await notifyFamily(tx, {
        familyId: category.familyId,
        entity: "product_category",
        id: categoryId,
        op: "updated",
      });
      return toCategoryDto(updated);
    }),
  );
}

export async function removeCategory(db: Database, userId: string, categoryId: string) {
  await db.transaction(async (tx) => {
    const category = await loadCategoryForMember(tx, userId, categoryId);
    await softDeleteCategory(tx, category.familyId, categoryId);
    await notifyFamily(tx, {
      familyId: category.familyId,
      entity: "product_category",
      id: categoryId,
      op: "deleted",
    });
  });
}

// ---------------------------------------------------------------- products

export async function getProducts(db: DbExecutor, userId: string, familyId: string) {
  await requireFamilyMembership(db, userId, familyId);
  return (await listProducts(db, familyId)).map(toProductDto);
}

export async function createProduct(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createProductSchema>,
): Promise<ProductDto> {
  return withDuplicateCheck(() =>
    db.transaction(async (tx) => {
      await requireFamilyMembership(tx, userId, familyId);
      if (input.categoryId) await requireCategoryInFamily(tx, familyId, input.categoryId);
      const product = await insertProduct(tx, {
        familyId,
        name: input.name,
        normalizedName: normalizeName(input.name),
        categoryId: input.categoryId ?? null,
        defaultUnit: input.defaultUnit ?? null,
      });
      await notifyFamily(tx, { familyId, entity: "product", id: product.id, op: "created" });
      return toProductDto(product);
    }),
  );
}

async function loadProductForMember(db: DbExecutor, userId: string, productId: string) {
  const product = await findProductById(db, productId);
  if (!product) throw new AppError("NOT_FOUND", "Product not found");
  await requireFamilyMembership(db, userId, product.familyId);
  return product;
}

export async function changeProduct(
  db: Database,
  userId: string,
  productId: string,
  input: z.infer<typeof updateProductSchema>,
): Promise<ProductDto> {
  return withDuplicateCheck(() =>
    db.transaction(async (tx) => {
      const product = await loadProductForMember(tx, userId, productId);
      if (input.categoryId) await requireCategoryInFamily(tx, product.familyId, input.categoryId);
      const updated = await updateProduct(tx, {
        familyId: product.familyId,
        productId,
        patch: {
          ...input,
          ...(input.name !== undefined ? { normalizedName: normalizeName(input.name) } : {}),
        },
      });
      if (!updated) throw new AppError("NOT_FOUND", "Product not found");
      await notifyFamily(tx, {
        familyId: product.familyId,
        entity: "product",
        id: productId,
        op: "updated",
      });
      return toProductDto(updated);
    }),
  );
}

export async function removeProduct(db: Database, userId: string, productId: string) {
  await db.transaction(async (tx) => {
    const product = await loadProductForMember(tx, userId, productId);
    await softDeleteProduct(tx, product.familyId, productId);
    await notifyFamily(tx, {
      familyId: product.familyId,
      entity: "product",
      id: productId,
      op: "deleted",
    });
  });
}
