import "server-only";

import { z } from "zod";

import { SHOPPING_COLLECT_MS } from "@/lib/notifications";
import { uuidSchema } from "@/lib/validation/http";
import type { DbExecutor } from "@/server/db/client";
import type { NotificationEventType } from "@/server/db/schema";
import {
  countUnread,
  listNotifications,
  markNotificationsRead,
} from "@/server/repositories/calendar.repository";
import {
  insertOutboxIfAbsent,
  listOtherActiveMemberIds,
} from "@/server/repositories/notification-jobs.repository";

// The in-app inbox of the current user (across all of their families).

export const markReadSchema = z
  .object({ ids: z.array(uuidSchema).min(1).max(100).optional() })
  .strict();

export type NotificationDto = {
  id: string;
  type: NotificationEventType;
  title: string;
  occursAt: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
};

export async function getNotifications(
  db: DbExecutor,
  userId: string,
): Promise<{ unread: number; items: NotificationDto[] }> {
  const [rows, unread] = await Promise.all([
    listNotifications(db, userId, 100),
    countUnread(db, userId),
  ]);
  return {
    unread,
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      occursAt: row.occursAt?.toISOString() ?? null,
      link: row.link,
      read: row.readAt !== null,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function getUnreadCount(db: DbExecutor, userId: string): Promise<number> {
  return countUnread(db, userId);
}

// Without `ids`, marks everything as read.
export async function markRead(
  db: DbExecutor,
  userId: string,
  input: z.infer<typeof markReadSchema>,
): Promise<void> {
  await markNotificationsRead(db, userId, input.ids ?? null);
}

// ---------------------------------------------------------------- triggers

// «Новые покупки»: the other members get one message about items added to a
// list within a few minutes (Phase 12C). Called in the transaction that adds
// the items; whether a recipient wants it is checked at delivery.
export async function queueShoppingAdded(
  db: DbExecutor,
  input: { familyId: string; listId: string; userId: string; now?: Date },
) {
  const now = input.now ?? new Date();
  const recipients = await listOtherActiveMemberIds(db, input.familyId, input.userId);
  await insertOutboxIfAbsent(
    db,
    recipients.map((recipientUserId) => ({
      familyId: input.familyId,
      recipientUserId,
      eventType: "SHOPPING_ADDED" as const,
      subjectType: "shopping_list",
      subjectId: input.listId,
      // The message lists the items added by others from this moment on.
      payload: { listId: input.listId, since: now.toISOString() },
      idempotencyKey: `shopping_added:${input.listId}:${recipientUserId}:${now.toISOString()}`,
      nextAttemptAt: new Date(now.getTime() + SHOPPING_COLLECT_MS),
    })),
  );
}
