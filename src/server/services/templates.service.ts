import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { LIST_TITLE_MAX, normalizeDecimal, type UnitCode } from "@/lib/shopping";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { notifyFamily } from "@/server/realtime/notify";
import {
  findActiveCategory,
  findActiveProduct,
  findListById,
  insertItemsSkippingDuplicates,
  listItems,
  lockList,
  touchList,
} from "@/server/repositories/shopping.repository";
import {
  findTemplateById,
  insertTemplate,
  listTemplateItems,
  listTemplatesWithCounts,
  renameTemplate,
  softDeleteTemplate,
} from "@/server/repositories/templates.repository";

import { requireFamilyMembership } from "./families.service";
import { queueShoppingAdded } from "./notifications.service";

const templateNameSchema = z.string().trim().min(1).max(LIST_TITLE_MAX);

export const createTemplateSchema = z
  .object({ name: templateNameSchema, fromListId: uuidSchema })
  .strict();
export const renameTemplateSchema = z.object({ name: templateNameSchema }).strict();
export const applyTemplateSchema = z.object({ listId: uuidSchema }).strict();

export type TemplateSummaryDto = { id: string; name: string; itemCount: number; createdAt: string };
export type TemplateItemDto = { id: string; name: string; quantity: string; unit: UnitCode | null };

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

async function loadTemplateForMember(db: DbExecutor, userId: string, templateId: string) {
  const template = await findTemplateById(db, templateId);
  if (!template) throw new AppError("NOT_FOUND", "Template not found");
  await requireFamilyMembership(db, userId, template.familyId);
  return template;
}

export async function getTemplates(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<TemplateSummaryDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  const templates = await listTemplatesWithCounts(db, familyId);
  return templates.map((template) => ({
    ...template,
    createdAt: template.createdAt.toISOString(),
  }));
}

export async function getTemplate(db: DbExecutor, userId: string, templateId: string) {
  const template = await loadTemplateForMember(db, userId, templateId);
  const items = await listTemplateItems(db, template.familyId, template.id);
  return {
    id: template.id,
    name: template.name,
    items: items.map((item): TemplateItemDto => ({
      id: item.id,
      name: item.name,
      quantity: normalizeDecimal(item.quantity),
      unit: item.unit as UnitCode | null,
    })),
  };
}

// Saves the list's items that are still wanted or were bought (not cancelled).
export async function createTemplateFromList(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createTemplateSchema>,
): Promise<TemplateSummaryDto> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const list = await findListById(tx, input.fromListId);
    if (!list || list.familyId !== familyId) {
      throw new AppError("NOT_FOUND", "Shopping list not found");
    }
    const items = (await listItems(tx, familyId, list.id)).filter(
      (item) => item.status !== "CANCELLED",
    );
    if (items.length === 0) throw unprocessable("LIST_EMPTY");

    const template = await insertTemplate(tx, {
      familyId,
      name: input.name,
      createdBy: userId,
      items: items.map((item) => ({
        productId: item.productId,
        categoryId: item.categoryId,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
      })),
    });
    await notifyFamily(tx, {
      familyId,
      entity: "shopping_template",
      id: template.id,
      op: "created",
    });
    return {
      id: template.id,
      name: template.name,
      itemCount: items.length,
      createdAt: template.createdAt.toISOString(),
    };
  });
}

export async function changeTemplateName(
  db: Database,
  userId: string,
  templateId: string,
  input: z.infer<typeof renameTemplateSchema>,
) {
  return db.transaction(async (tx) => {
    const template = await loadTemplateForMember(tx, userId, templateId);
    const updated = await renameTemplate(tx, {
      familyId: template.familyId,
      templateId,
      name: input.name,
    });
    if (!updated) throw new AppError("NOT_FOUND", "Template not found");
    await notifyFamily(tx, {
      familyId: template.familyId,
      entity: "shopping_template",
      id: templateId,
      op: "updated",
    });
    return { id: updated.id, name: updated.name };
  });
}

export async function removeTemplate(db: Database, userId: string, templateId: string) {
  await db.transaction(async (tx) => {
    const template = await loadTemplateForMember(tx, userId, templateId);
    await softDeleteTemplate(tx, template.familyId, templateId);
    await notifyFamily(tx, {
      familyId: template.familyId,
      entity: "shopping_template",
      id: templateId,
      op: "deleted",
    });
  });
}

// Adds the template's items to a list. Each created item gets the key
// `<requestKey>:<templateItemId>`, so a retried request adds nothing twice.
export async function applyTemplate(
  db: Database,
  userId: string,
  templateId: string,
  input: z.infer<typeof applyTemplateSchema>,
  idempotencyKey: string,
): Promise<{ added: number }> {
  return db.transaction(async (tx) => {
    const template = await loadTemplateForMember(tx, userId, templateId);
    const familyId = template.familyId;
    const list = await lockList(tx, familyId, input.listId);
    // A list from another family is reported exactly like a missing one.
    if (!list) throw new AppError("NOT_FOUND", "Shopping list not found");
    if (list.status === "ARCHIVED") throw unprocessable("LIST_ARCHIVED");

    const templateItems = await listTemplateItems(tx, familyId, templateId);
    const rows = [];
    for (const item of templateItems) {
      // Catalog entries deleted since the template was saved are dropped.
      const productId =
        item.productId && (await findActiveProduct(tx, familyId, item.productId))
          ? item.productId
          : null;
      const categoryId =
        item.categoryId && (await findActiveCategory(tx, familyId, item.categoryId))
          ? item.categoryId
          : null;
      rows.push({
        familyId,
        listId: list.id,
        productId,
        categoryId,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        note: null,
        createdBy: userId,
        idempotencyKey: `${idempotencyKey}:${item.id}`,
      });
    }
    const inserted = await insertItemsSkippingDuplicates(tx, rows);
    if (inserted.length > 0) {
      await touchList(tx, familyId, list.id);
      await queueShoppingAdded(tx, {
        familyId,
        listId: list.id,
        userId,
        now: inserted[0]?.createdAt,
      });
      await notifyFamily(tx, {
        familyId,
        entity: "shopping_list",
        id: list.id,
        op: "updated",
      });
    }
    return { added: inserted.length };
  });
}
