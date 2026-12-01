import "server-only";

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  shoppingTemplateItems,
  shoppingTemplates,
  type ShoppingTemplate,
  type ShoppingTemplateItem,
} from "@/server/db/schema";

export async function listTemplatesWithCounts(db: DbExecutor, familyId: string) {
  return db
    .select({
      id: shoppingTemplates.id,
      name: shoppingTemplates.name,
      createdAt: shoppingTemplates.createdAt,
      itemCount: sql<number>`count(${shoppingTemplateItems.id})::int`,
    })
    .from(shoppingTemplates)
    .leftJoin(shoppingTemplateItems, eq(shoppingTemplateItems.templateId, shoppingTemplates.id))
    .where(and(eq(shoppingTemplates.familyId, familyId), isNull(shoppingTemplates.deletedAt)))
    .groupBy(shoppingTemplates.id)
    .orderBy(desc(shoppingTemplates.createdAt));
}

export async function findTemplateById(
  db: DbExecutor,
  templateId: string,
): Promise<ShoppingTemplate | null> {
  const [template] = await db
    .select()
    .from(shoppingTemplates)
    .where(and(eq(shoppingTemplates.id, templateId), isNull(shoppingTemplates.deletedAt)))
    .limit(1);
  return template ?? null;
}

export async function listTemplateItems(
  db: DbExecutor,
  familyId: string,
  templateId: string,
): Promise<ShoppingTemplateItem[]> {
  return db
    .select()
    .from(shoppingTemplateItems)
    .where(
      and(
        eq(shoppingTemplateItems.familyId, familyId),
        eq(shoppingTemplateItems.templateId, templateId),
      ),
    )
    .orderBy(asc(shoppingTemplateItems.sortOrder));
}

export async function insertTemplate(
  db: DbExecutor,
  input: {
    familyId: string;
    name: string;
    createdBy: string;
    items: Array<{
      productId: string | null;
      categoryId: string | null;
      name: string;
      quantity: string;
      unit: string | null;
    }>;
  },
): Promise<ShoppingTemplate> {
  const [template] = await db
    .insert(shoppingTemplates)
    .values({ familyId: input.familyId, name: input.name, createdBy: input.createdBy })
    .returning();
  if (!template) throw new Error("Template insert returned no row");
  if (input.items.length > 0) {
    await db.insert(shoppingTemplateItems).values(
      input.items.map((item, index) => ({
        ...item,
        familyId: input.familyId,
        templateId: template.id,
        sortOrder: index,
      })),
    );
  }
  return template;
}

export async function renameTemplate(
  db: DbExecutor,
  input: { familyId: string; templateId: string; name: string },
): Promise<ShoppingTemplate | null> {
  const [template] = await db
    .update(shoppingTemplates)
    .set({ name: input.name })
    .where(
      and(
        eq(shoppingTemplates.id, input.templateId),
        eq(shoppingTemplates.familyId, input.familyId),
        isNull(shoppingTemplates.deletedAt),
      ),
    )
    .returning();
  return template ?? null;
}

export async function softDeleteTemplate(db: DbExecutor, familyId: string, templateId: string) {
  const deleted = await db
    .update(shoppingTemplates)
    .set({ deletedAt: sql`now()` })
    .where(
      and(
        eq(shoppingTemplates.id, templateId),
        eq(shoppingTemplates.familyId, familyId),
        isNull(shoppingTemplates.deletedAt),
      ),
    )
    .returning({ id: shoppingTemplates.id });
  return deleted.length > 0;
}
