import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { notificationOutbox } from "./tasks";
import { users } from "./users";

const userRef = (name = "user_id") =>
  uuid(name)
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// A verified link between an application user and their private chat with
// the bot. Created only by `/start <one-time token>` (docs/ARCHITECTURE.md §5.3).
export const telegramConnections = pgTable(
  "telegram_connections",
  {
    id: primaryId(),
    userId: userRef().unique(),
    // Telegram IDs fit in 53 bits, so a JS number is exact.
    telegramUserId: bigint("telegram_user_id", { mode: "number" }).notNull().unique(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    // Family the bot commands work with; re-verified on every use.
    activeFamilyId: uuid("active_family_id").references(() => families.id, {
      onDelete: "set null",
    }),
    // Text waiting for the user to pick a shopping list (`/add` with several lists).
    pendingAddText: text("pending_add_text"),
    botStartedAt: timestamptz("bot_started_at").notNull(),
    // Set when Telegram reports the bot was blocked; no messages are sent then.
    blockedAt: timestamptz("blocked_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "telegram_connections_pending_length",
      sql`${t.pendingAddText} IS NULL OR length(${t.pendingAddText}) <= 200`,
    ),
  ],
);

// One-time account-linking tokens (only the SHA-256 hash is stored).
export const telegramLinkTokens = pgTable(
  "telegram_link_tokens",
  {
    id: primaryId(),
    userId: userRef(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamptz("expires_at").notNull(),
    usedAt: timestamptz("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("telegram_link_tokens_user_idx").on(t.userId)],
);

// Processed update IDs: a redelivered webhook or poll never repeats an action.
export const telegramUpdates = pgTable("telegram_updates", {
  updateId: bigint("update_id", { mode: "number" }).primaryKey(),
  receivedAt: timestamptz("received_at").notNull().defaultNow(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: primaryId(),
    userId: userRef(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    authSecret: text("auth_secret").notNull(),
    userAgent: text("user_agent"),
    // Deactivated when the push service reports the subscription is gone.
    active: boolean("active").notNull().default(true),
    lastErrorCode: text("last_error_code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("push_subscriptions_user_active_idx").on(t.userId, t.active),
    check("push_subscriptions_endpoint_https", sql`${t.endpoint} LIKE 'https://%'`),
  ],
);

export const NOTIFICATION_CHANNELS = ["TELEGRAM", "WEB_PUSH"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

// Per-user channel switches. No row means "enabled": a connected channel
// works until the user turns it off. In-app notifications are always on.
export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: primaryId(),
    userId: userRef(),
    channel: text("channel").$type<NotificationChannel>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("notification_preferences_user_channel_unique").on(t.userId, t.channel),
    check("notification_preferences_channel_valid", sql`${t.channel} IN ('TELEGRAM', 'WEB_PUSH')`),
  ],
);

export const DELIVERY_STATUSES = ["SENT", "FAILED"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

// One row per outbox event, channel and target (chat or push subscription).
// A target already SENT is never sent again when the event is retried.
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: primaryId(),
    outboxId: uuid("outbox_id")
      .notNull()
      .references(() => notificationOutbox.id, { onDelete: "cascade" }),
    recipientUserId: userRef("recipient_user_id"),
    channel: text("channel").$type<NotificationChannel>().notNull(),
    // Chat ID or push subscription ID.
    target: text("target").notNull(),
    status: text("status").$type<DeliveryStatus>().notNull(),
    attempts: integer("attempts").notNull().default(1),
    errorCode: text("error_code"),
    providerMessageId: text("provider_message_id"),
    sentAt: timestamptz("sent_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("notification_deliveries_target_unique").on(t.outboxId, t.channel, t.target),
    index("notification_deliveries_recipient_idx").on(t.recipientUserId, t.createdAt.desc()),
    check("notification_deliveries_channel_valid", sql`${t.channel} IN ('TELEGRAM', 'WEB_PUSH')`),
    check("notification_deliveries_status_valid", sql`${t.status} IN ('SENT', 'FAILED')`),
  ],
);

export type TelegramConnection = typeof telegramConnections.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type NotificationDelivery = typeof notificationDeliveries.$inferSelect;
