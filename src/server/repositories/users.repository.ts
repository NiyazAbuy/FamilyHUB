import "server-only";

import { eq, sql } from "drizzle-orm";

import type { Database, DbExecutor } from "@/server/db/client";
import { users, userSettings, type User, type UserSettings } from "@/server/db/schema";

export type TelegramProfile = {
  telegramSub: string;
  telegramUserId?: number | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  photoUrl?: string | null;
};

export async function findUserById(db: DbExecutor, userId: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user ?? null;
}

export async function findUserByTelegramSub(
  db: DbExecutor,
  telegramSub: string,
): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.telegramSub, telegramSub)).limit(1);
  return user ?? null;
}

export async function findUserSettings(
  db: DbExecutor,
  userId: string,
): Promise<UserSettings | null> {
  const [settings] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return settings ?? null;
}

export type UserSettingsPatch = Partial<
  Pick<
    UserSettings,
    | "theme"
    | "digestEnabled"
    | "digestTime"
    | "quietHoursEnabled"
    | "quietStart"
    | "quietEnd"
    | "shoppingAlerts"
  >
>;

// Upsert keeps this safe even if the settings row is missing for a legacy user.
export async function updateUserSettings(
  db: DbExecutor,
  userId: string,
  patch: UserSettingsPatch,
): Promise<UserSettings> {
  const [settings] = await db
    .insert(userSettings)
    .values({ userId, ...patch })
    .onConflictDoUpdate({ target: userSettings.userId, set: patch })
    .returning();
  if (!settings) throw new Error("User settings upsert returned no row");
  return settings;
}

// Creates the user on first sign-in or refreshes profile fields on later sign-ins,
// and guarantees a settings row exists. Runs in one transaction.
export async function upsertUserFromTelegram(
  db: Database,
  profile: TelegramProfile,
): Promise<User> {
  return db.transaction(async (tx) => {
    const values = {
      telegramSub: profile.telegramSub,
      telegramUserId: profile.telegramUserId ?? null,
      username: profile.username ?? null,
      firstName: profile.firstName ?? null,
      lastName: profile.lastName ?? null,
      photoUrl: profile.photoUrl ?? null,
    };

    const [user] = await tx
      .insert(users)
      .values(values)
      .onConflictDoUpdate({
        target: users.telegramSub,
        set: {
          telegramUserId: sql`excluded.telegram_user_id`,
          username: sql`excluded.username`,
          firstName: sql`excluded.first_name`,
          lastName: sql`excluded.last_name`,
          photoUrl: sql`excluded.photo_url`,
        },
      })
      .returning();

    if (!user) throw new Error("User upsert returned no row");

    await tx.insert(userSettings).values({ userId: user.id }).onConflictDoNothing();

    return user;
  });
}
