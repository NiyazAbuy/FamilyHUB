import "server-only";

import { z } from "zod";

import { ACTIVITY_SECTIONS, SECTION_ENTITY_TYPES, type ActivityAction } from "@/lib/activity";
import { addDays } from "@/lib/inventory";
import { zonedToUtc } from "@/lib/tasks";
import { uuidSchema } from "@/lib/validation/http";
import type { DbExecutor } from "@/server/db/client";
import { listActivity } from "@/server/repositories/activity.repository";

import { requireFamilyMembership } from "./families.service";

const PAGE_SIZE = 50;

export const activityQuerySchema = z.object({
  section: z.enum(ACTIVITY_SECTIONS).optional(),
  actorId: uuidSchema.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  // Opaque cursor from the previous page: "<createdAt ISO>|<id>".
  cursor: z
    .string()
    .regex(/^[0-9T:.\-Z]+\|[0-9a-f-]{36}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE).default(PAGE_SIZE),
});

export type ActivityEntryDto = {
  id: string;
  action: ActivityAction;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, string>;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
};

// Read-only family history. Dates filter by the family's calendar days.
export async function getActivity(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query: z.infer<typeof activityQuerySchema>,
): Promise<{ entries: ActivityEntryDto[]; nextCursor: string | null }> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const [cursorAt, cursorId] = query.cursor?.split("|") ?? [];
  const rows = await listActivity(db, {
    familyId,
    userId: query.actorId,
    entityTypes: query.section ? SECTION_ENTITY_TYPES[query.section] : undefined,
    fromInstant: query.from ? zonedToUtc(query.from, "00:00", family.timezone) : undefined,
    toInstant: query.to ? zonedToUtc(addDays(query.to, 1), "00:00", family.timezone) : undefined,
    before: cursorAt && cursorId ? { createdAt: new Date(cursorAt), id: cursorId } : undefined,
    limit: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    entries: page.map((row) => ({
      id: row.id,
      action: row.action as ActivityAction,
      entityType: row.entityType,
      entityId: row.entityId,
      metadata: row.metadata,
      actorId: row.userId,
      actorName: row.userId
        ? [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || null
        : null,
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor:
      rows.length > query.limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
  };
}
