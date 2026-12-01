import "server-only";

import type { Database } from "@/server/db/client";
import type { User } from "@/server/db/schema";
import { getServerEnv } from "@/server/env";
import { startSession } from "@/server/auth/session";
import type { TelegramOidcConfig } from "@/server/auth/telegram-oidc";
import {
  findUserSettings,
  upsertUserFromTelegram,
  type TelegramProfile,
} from "@/server/repositories/users.repository";

export const TELEGRAM_CALLBACK_PATH = "/api/v1/auth/telegram/callback";

// Null when Telegram sign-in is not configured for this deployment.
export function getTelegramOidcConfig(): TelegramOidcConfig | null {
  const env = getServerEnv();
  if (!env.TELEGRAM_OIDC_CLIENT_ID || !env.TELEGRAM_OIDC_CLIENT_SECRET) return null;
  return {
    clientId: env.TELEGRAM_OIDC_CLIENT_ID,
    clientSecret: env.TELEGRAM_OIDC_CLIENT_SECRET,
    redirectUri: new URL(TELEGRAM_CALLBACK_PATH, env.NEXT_PUBLIC_APP_URL).toString(),
  };
}

export function isDevLoginEnabled(): boolean {
  const env = getServerEnv();
  return env.ENABLE_DEV_LOGIN && env.APP_ENV !== "production";
}

// Finds or creates the user (with settings, atomically), then opens a new session.
export async function signIn(db: Database, profile: TelegramProfile) {
  const user = await upsertUserFromTelegram(db, profile);
  const { token, session } = await startSession(db, user.id);
  return { user, token, session };
}

export type PublicUser = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
};

// Fields safe to send to the browser (no Telegram subject or internal IDs).
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    photoUrl: user.photoUrl,
  };
}

export async function getProfile(db: Database, user: User) {
  const settings = await findUserSettings(db, user.id);
  return {
    user: toPublicUser(user),
    settings: settings
      ? { theme: settings.theme, locale: settings.locale, timezone: settings.timezone }
      : null,
  };
}
