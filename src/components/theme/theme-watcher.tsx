"use client";

import { useEffect } from "react";

import type { ThemePreference } from "@/lib/theme";

import { getThemePreference, setThemePreference, useThemePreference } from "./theme-store";

// Mounted once in the root layout: keeps the page in sync with system theme
// changes and with theme changes made in other tabs.
export function ThemeWatcher() {
  useThemePreference();
  return null;
}

// Mounted in the signed-in shell: the preference saved in the user's profile
// wins over this browser's copy, so the theme follows the user across devices.
export function ThemeSync({ serverTheme }: { serverTheme: ThemePreference }) {
  useEffect(() => {
    if (getThemePreference() !== serverTheme) setThemePreference(serverTheme);
  }, [serverTheme]);
  return null;
}
