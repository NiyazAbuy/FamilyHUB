"use client";

import { useSyncExternalStore } from "react";

import {
  DARK_SCHEME_QUERY,
  isThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/lib/theme";

// A tiny external store for the theme preference kept in localStorage.
// The server's copy (user_settings.theme) is reconciled by <ThemeSync>.
const listeners = new Set<() => void>();

function readStoredPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "SYSTEM";
  } catch {
    // Storage can be blocked (privacy mode); the system theme is the safe default.
    return "SYSTEM";
  }
}

export function applyTheme(preference: ThemePreference): void {
  const dark = resolveTheme(preference, window.matchMedia(DARK_SCHEME_QUERY).matches) === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

function notify() {
  applyTheme(readStoredPreference());
  for (const listener of listeners) listener();
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Without storage the choice still applies to this page; the server copy
    // restores it on the next visit.
    applyTheme(preference);
    return;
  }
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.matchMedia(DARK_SCHEME_QUERY).addEventListener("change", notify);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      window.matchMedia(DARK_SCHEME_QUERY).removeEventListener("change", notify);
    }
  };
}

function onStorage(event: StorageEvent) {
  // Another tab changed the theme.
  if (event.key === THEME_STORAGE_KEY) notify();
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, readStoredPreference, () => "SYSTEM");
}

export { readStoredPreference as getThemePreference };
