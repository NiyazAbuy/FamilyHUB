import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { shortClock } from "@/lib/notifications";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme";
import type { DbExecutor } from "@/server/db/client";
import type { UserSettings } from "@/server/db/schema";
import { findUserSettings, updateUserSettings } from "@/server/repositories/users.repository";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const updateSettingsSchema = z
  .object({
    theme: z.enum(THEME_PREFERENCES),
    // Notifications (Phase 12C); times in the family's time zone.
    digestEnabled: z.boolean(),
    digestTime: clock,
    quietHoursEnabled: z.boolean(),
    quietStart: clock,
    quietEnd: clock,
    shoppingAlerts: z.boolean(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export type NotificationSettingsDto = {
  digestEnabled: boolean;
  digestTime: string;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  shoppingAlerts: boolean;
};

export type SettingsDto = {
  theme: ThemePreference;
  locale: string;
  timezone: string | null;
  notifications: NotificationSettingsDto;
};

function toSettingsDto(settings: UserSettings | null): SettingsDto {
  return {
    theme: (settings?.theme as ThemePreference | undefined) ?? "SYSTEM",
    locale: settings?.locale ?? "ru",
    timezone: settings?.timezone ?? null,
    notifications: {
      digestEnabled: settings?.digestEnabled ?? true,
      digestTime: shortClock(settings?.digestTime ?? "08:00"),
      quietHoursEnabled: settings?.quietHoursEnabled ?? true,
      quietStart: shortClock(settings?.quietStart ?? "23:00"),
      quietEnd: shortClock(settings?.quietEnd ?? "08:00"),
      shoppingAlerts: settings?.shoppingAlerts ?? true,
    },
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
  if (patch.quietStart !== undefined || patch.quietEnd !== undefined) {
    const current = toSettingsDto(await findUserSettings(db, userId)).notifications;
    if ((patch.quietStart ?? current.quietStart) === (patch.quietEnd ?? current.quietEnd)) {
      throw new AppError("UNPROCESSABLE", "Quiet hours must not be empty", {
        details: [{ field: "quietEnd", reason: "QUIET_HOURS_EMPTY" }],
      });
    }
  }
  return toSettingsDto(await updateUserSettings(db, userId, patch));
}
