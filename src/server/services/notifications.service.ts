import "server-only";

import { z } from "zod";

import { uuidSchema } from "@/lib/validation/http";
import type { DbExecutor } from "@/server/db/client";
import type { NotificationEventType } from "@/server/db/schema";
import {
  countUnread,
  listNotifications,
  markNotificationsRead,
} from "@/server/repositories/calendar.repository";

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
