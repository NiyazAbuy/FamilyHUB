import "server-only";

import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  notificationDeliveries,
  notificationPreferences,
  pushSubscriptions,
  telegramConnections,
  telegramLinkTokens,
  telegramUpdates,
  type NotificationChannel,
  type PushSubscription,
  type TelegramConnection,
} from "@/server/db/schema";

// ---------------------------------------------------------------- telegram

// Records an update ID; false when it was already processed.
export async function claimTelegramUpdate(db: DbExecutor, updateId: number): Promise<boolean> {
  const rows = await db
    .insert(telegramUpdates)
    .values({ updateId })
    .onConflictDoNothing()
    .returning({ updateId: telegramUpdates.updateId });
  return rows.length > 0;
}

// Lets a failed update be processed again when Telegram redelivers it.
export async function releaseTelegramUpdate(db: DbExecutor, updateId: number) {
  await db.delete(telegramUpdates).where(eq(telegramUpdates.updateId, updateId));
}

export async function insertLinkToken(
  db: DbExecutor,
  values: { userId: string; tokenHash: string; expiresAt: Date },
) {
  await db.insert(telegramLinkTokens).values(values);
}

// Locks an unused, unexpired token for consumption.
export async function lockLinkToken(db: DbExecutor, tokenHash: string, now: Date) {
  const [token] = await db
    .select()
    .from(telegramLinkTokens)
    .where(
      and(
        eq(telegramLinkTokens.tokenHash, tokenHash),
        isNull(telegramLinkTokens.usedAt),
        gt(telegramLinkTokens.expiresAt, now),
      ),
    )
    .for("update")
    .limit(1);
  return token ?? null;
}

export async function markLinkTokenUsed(db: DbExecutor, id: string, now: Date) {
  await db.update(telegramLinkTokens).set({ usedAt: now }).where(eq(telegramLinkTokens.id, id));
}

export async function findConnectionByUser(
  db: DbExecutor,
  userId: string,
): Promise<TelegramConnection | null> {
  const [row] = await db
    .select()
    .from(telegramConnections)
    .where(eq(telegramConnections.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function findConnectionByTelegramUser(
  db: DbExecutor,
  telegramUserId: number,
): Promise<TelegramConnection | null> {
  const [row] = await db
    .select()
    .from(telegramConnections)
    .where(eq(telegramConnections.telegramUserId, telegramUserId))
    .limit(1);
  return row ?? null;
}

export async function upsertConnection(
  db: DbExecutor,
  values: { userId: string; telegramUserId: number; chatId: number; now: Date },
) {
  await db
    .insert(telegramConnections)
    .values({
      userId: values.userId,
      telegramUserId: values.telegramUserId,
      chatId: values.chatId,
      botStartedAt: values.now,
    })
    .onConflictDoUpdate({
      target: telegramConnections.userId,
      set: {
        telegramUserId: values.telegramUserId,
        chatId: values.chatId,
        botStartedAt: values.now,
        blockedAt: null,
        pendingAddText: null,
      },
    });
}

export async function updateConnection(
  db: DbExecutor,
  id: string,
  patch: Partial<
    Pick<TelegramConnection, "activeFamilyId" | "pendingAddText" | "blockedAt" | "botStartedAt">
  >,
) {
  await db.update(telegramConnections).set(patch).where(eq(telegramConnections.id, id));
}

export async function deleteConnection(db: DbExecutor, userId: string) {
  await db.delete(telegramConnections).where(eq(telegramConnections.userId, userId));
}

// ---------------------------------------------------------------- push

export async function upsertPushSubscription(
  db: DbExecutor,
  values: {
    userId: string;
    endpoint: string;
    p256dh: string;
    authSecret: string;
    userAgent: string | null;
  },
) {
  // An endpoint belongs to one browser; re-subscribing moves it to the
  // current user and reactivates it.
  await db
    .insert(pushSubscriptions)
    .values(values)
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId: values.userId,
        p256dh: values.p256dh,
        authSecret: values.authSecret,
        userAgent: values.userAgent,
        active: true,
        lastErrorCode: null,
      },
    });
}

export async function deactivatePushSubscription(
  db: DbExecutor,
  input: { userId?: string; endpoint?: string; id?: string; errorCode?: string },
) {
  await db
    .update(pushSubscriptions)
    .set({ active: false, lastErrorCode: input.errorCode ?? null })
    .where(
      and(
        input.id ? eq(pushSubscriptions.id, input.id) : undefined,
        input.endpoint ? eq(pushSubscriptions.endpoint, input.endpoint) : undefined,
        input.userId ? eq(pushSubscriptions.userId, input.userId) : undefined,
      ),
    );
}

export async function listActivePushSubscriptions(
  db: DbExecutor,
  userId: string,
): Promise<PushSubscription[]> {
  return db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.active, true)));
}

export async function setPushError(db: DbExecutor, id: string, errorCode: string | null) {
  await db
    .update(pushSubscriptions)
    .set({ lastErrorCode: errorCode })
    .where(eq(pushSubscriptions.id, id));
}

// ---------------------------------------------------------------- preferences

export async function listPreferences(db: DbExecutor, userId: string) {
  return db
    .select({ channel: notificationPreferences.channel, enabled: notificationPreferences.enabled })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId));
}

export async function setPreference(
  db: DbExecutor,
  values: { userId: string; channel: NotificationChannel; enabled: boolean },
) {
  await db
    .insert(notificationPreferences)
    .values(values)
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.channel],
      set: { enabled: values.enabled },
    });
}

// ---------------------------------------------------------------- deliveries

export async function findSentDelivery(
  db: DbExecutor,
  input: { outboxId: string; channel: NotificationChannel; target: string },
) {
  const [row] = await db
    .select({ id: notificationDeliveries.id })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.outboxId, input.outboxId),
        eq(notificationDeliveries.channel, input.channel),
        eq(notificationDeliveries.target, input.target),
        eq(notificationDeliveries.status, "SENT"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function recordDelivery(
  db: DbExecutor,
  values: {
    outboxId: string;
    recipientUserId: string;
    channel: NotificationChannel;
    target: string;
    status: "SENT" | "FAILED";
    errorCode: string | null;
    providerMessageId: string | null;
    now: Date;
  },
) {
  const { now, ...row } = values;
  await db
    .insert(notificationDeliveries)
    .values({ ...row, sentAt: row.status === "SENT" ? now : null })
    .onConflictDoUpdate({
      target: [
        notificationDeliveries.outboxId,
        notificationDeliveries.channel,
        notificationDeliveries.target,
      ],
      set: {
        status: row.status,
        errorCode: row.errorCode,
        providerMessageId: row.providerMessageId,
        sentAt: row.status === "SENT" ? now : null,
        attempts: sql`${notificationDeliveries.attempts} + 1`,
      },
    });
}

// The user's most recent failed delivery per channel (shown in settings).
export async function latestFailures(db: DbExecutor, userId: string) {
  return db
    .select({
      channel: notificationDeliveries.channel,
      errorCode: notificationDeliveries.errorCode,
      at: notificationDeliveries.updatedAt,
    })
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.recipientUserId, userId),
        eq(notificationDeliveries.status, "FAILED"),
      ),
    )
    .orderBy(desc(notificationDeliveries.updatedAt))
    .limit(10);
}
