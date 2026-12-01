import "server-only";

import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";

import { entityTypeOf, type ActivityAction } from "@/lib/activity";
import type { DbExecutor } from "@/server/db/client";
import { activityLogs, users } from "@/server/db/schema";

// Writes one history entry. Call inside the transaction of the action, so the
// entry exists exactly when the action committed.
export async function logActivity(
  db: DbExecutor,
  entry: {
    familyId: string;
    userId: string | null;
    action: ActivityAction;
    entityId?: string | null;
    metadata?: Record<string, string>;
  },
) {
  await db.insert(activityLogs).values({
    familyId: entry.familyId,
    userId: entry.userId,
    action: entry.action,
    entityType: entityTypeOf(entry.action),
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
  });
}

export async function listActivity(
  db: DbExecutor,
  filter: {
    familyId: string;
    userId?: string;
    entityTypes?: string[];
    fromInstant?: Date;
    toInstant?: Date;
    before?: { createdAt: Date; id: string };
    limit: number;
  },
) {
  return db
    .select({
      id: activityLogs.id,
      action: activityLogs.action,
      entityType: activityLogs.entityType,
      entityId: activityLogs.entityId,
      metadata: activityLogs.metadata,
      createdAt: activityLogs.createdAt,
      userId: activityLogs.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(activityLogs)
    .leftJoin(users, eq(users.id, activityLogs.userId))
    .where(
      and(
        eq(activityLogs.familyId, filter.familyId),
        filter.userId ? eq(activityLogs.userId, filter.userId) : undefined,
        filter.entityTypes ? inArray(activityLogs.entityType, filter.entityTypes) : undefined,
        filter.fromInstant ? gte(activityLogs.createdAt, filter.fromInstant) : undefined,
        filter.toInstant ? lt(activityLogs.createdAt, filter.toInstant) : undefined,
        filter.before
          ? sql`(${activityLogs.createdAt}, ${activityLogs.id}) < (${filter.before.createdAt.toISOString()}::timestamptz, ${filter.before.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
    .limit(filter.limit);
}
