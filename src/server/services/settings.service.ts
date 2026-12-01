import "server-only";

import { z } from "zod";

import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme";
import type { DbExecutor } from "@/server/db/client";
import type { UserSettings } from "@/server/db/schema";
import { findUserSettings, updateUserSettings } from "@/server/repositories/users.repository";

export const updateSettingsSchema = z
  .object({ theme: z.enum(THEME_PREFERENCES) })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export type SettingsDto = { theme: ThemePreference; locale: string; timezone: string | null };

function toSettingsDto(settings: UserSettings | null): SettingsDto {
  return {
    theme: (settings?.theme as ThemePreference | undefined) ?? "SYSTEM",
    locale: settings?.locale ?? "ru",
    timezone: settings?.timezone ?? null,
  };
}

export async function getSettings(db: DbExecutor, userId: string): Promise<SettingsDto> {
  return toSettingsDto(await findUserSettings(db, userId));
}

// Settings always belong to the authenticated user; the caller passes the
// user ID from the session, never from the request.
export async function changeSettings(
  db: DbExecutor,
  userId: string,
  patch: z.infer<typeof updateSettingsSchema>,
): Promise<SettingsDto> {
  return toSettingsDto(await updateUserSettings(db, userId, patch));
}
