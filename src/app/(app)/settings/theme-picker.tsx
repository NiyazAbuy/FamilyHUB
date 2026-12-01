"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "cn";

import { setThemePreference, useThemePreference } from "@/components/theme/theme-store";
import { apiRequest } from "@/lib/api/client";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme";

const ICONS: Record<ThemePreference, LucideIcon> = { LIGHT: Sun, DARK: Moon, SYSTEM: Monitor };

// Applies the theme immediately, then saves it to the profile. If saving
// fails, the previous theme is restored so the browser and server agree.
export function ThemePicker() {
  const t = useTranslations("Settings");
  const router = useRouter();
  const current = useThemePreference();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function choose(next: ThemePreference) {
    if (next === current || saving) return;
    const previous = current;
    setThemePreference(next);
    setSaving(true);
    setFailed(false);
    try {
      await apiRequest("/me/settings", { method: "PATCH", body: { theme: next } });
      router.refresh();
    } catch {
      setThemePreference(previous);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-3" aria-busy={saving}>
      <legend className="mb-1 text-sm font-medium">{t("themeLabel")}</legend>
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
        {THEME_PREFERENCES.map((value) => {
          const Icon = ICONS[value];
          const checked = current === value;
          return (
            <label
              key={value}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors",
                "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                checked ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name="theme"
                value={value}
                checked={checked}
                onChange={() => choose(value)}
                className="sr-only"
              />
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t(`themes.${value}`)}</span>
              <span
                aria-hidden
                className={cn(
                  "size-4 shrink-0 rounded-full border-2",
                  checked
                    ? "border-primary bg-primary shadow-[inset_0_0_0_2px_var(--accent)]"
                    : "border-input",
                )}
              />
            </label>
          );
        })}
      </div>
      <p className="text-sm text-muted-foreground">{t("themeHint")}</p>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("saveFailed")}
        </p>
      )}
    </fieldset>
  );
}
