import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";

export const users = pgTable(
  "users",
  {
    id: primaryId(),
    // Stable OIDC subject from Telegram.
    telegramSub: text("telegram_sub").notNull().unique(),
    // Telegram user IDs fit in 53 bits, so a JS number is exact.
    telegramUserId: bigint("telegram_user_id", { mode: "number" }).unique(),
    username: text("username"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    photoUrl: text("photo_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("users_telegram_sub_not_blank", sql`btrim(${t.telegramSub}) <> ''`)],
);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: primaryId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // SHA-256 hash of the session token; the raw token is never stored.
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamptz("expires_at").notNull(),
    revokedAt: timestamptz("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("user_sessions_user_id_idx").on(t.userId),
    check("user_sessions_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

export const userSettings = pgTable(
  "user_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    theme: text("theme").notNull().default("SYSTEM"),
    locale: text("locale").notNull().default("ru"),
    timezone: text("timezone").notNull().default("Europe/Moscow"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("user_settings_theme_valid", sql`${t.theme} IN ('LIGHT', 'DARK', 'SYSTEM')`)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserSession = typeof userSessions.$inferSelect;
export type UserSettings = typeof userSettings.$inferSelect;
