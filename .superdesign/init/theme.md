# Theme — design tokens

> Superdesign init file for Family Hub. Generated 2026-12-03 from the repository; regenerate when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`.

There is no `tailwind.config.*`: Tailwind v4 is configured in CSS (`@theme inline` in `globals.css`). Fonts are set in `src/app/layout.tsx` (see `layouts.md`).

# Part 1 — Compact token summary

Use these semantic tokens as Tailwind classes (`bg-card`, `text-muted-foreground`, `border-border`, `ring-ring/50`). Never hardcode colors. Light is `:root`, dark is `.dark` on `<html>` (Light / Dark / System preference, applied before first paint). Hex values are sRGB approximations of the OKLCH source.

## Colors

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `oklch(0.975 0.006 85)` #f9f6f2 | `oklch(0.2 0.005 120)` #161614 | Page |
| `foreground` | `oklch(0.25 0.008 260)` #1f2226 | `oklch(0.93 0.006 85)` #eae8e3 | Text |
| `card`, `popover` | `oklch(0.995 0.003 85)` #fefdfb | `oklch(0.245 0.006 120)` #20211e | Surfaces, sheets |
| `primary` | `oklch(0.48 0.07 150)` #3f6948 | `oklch(0.72 0.07 150)` #85b18e | Brand green, primary action, active nav |
| `primary-foreground` | #f8fbf8 | #101911 | On primary |
| `secondary` | #eeebe4 | #2d2e2b | Secondary button |
| `muted` | #eeebe5 | #2d2e2b | Hover fill, skeleton, segmented track |
| `muted-foreground` | #585b61 | #a7a49f | Meta and helper text |
| `accent` | #ddeddf | #28372b | Active nav pill, avatar, soft highlight |
| `accent-foreground` | #1f3423 | #d1e4d4 | On accent |
| `destructive` | `oklch(0.55 0.2 27)` #cc2827 | `oklch(0.7 0.17 25)` #f66d67 | Errors, delete (soft: `bg-destructive/10`) |
| `warning` | `oklch(0.666 0.179 58.3)` #e17100 | `oklch(0.769 0.188 70.1)` #fe9a00 | Attention: expiring, low stock, high priority (dots, rings, `bg-warning/15`) |
| `warning-foreground` | #973c00 | #ffd230 | Warning text on surfaces and on `bg-warning/15` |
| `info` | `oklch(0.588 0.158 242)` #0084d1 | `oklch(0.685 0.169 237.3)` #00a6f4 | Reminders |
| `birthday` | #e17100 | #fe9a00 | Birthdays (category color) |
| `border`, `input` | #dedad3 | white 10% / 15% | Hairlines, input outlines |
| `ring` | #628c6a | #678b6d | Focus ring, used at 50% |
| `sidebar` | #f4f1ed | #1b1c19 | Desktop sidebar (`sidebar-*` mirror the main tokens) |
| `chart-1…5` | #4e7f58 #328bb0 #c78a3b #90589d #c15e50 | lighter, same hues | Recharts |

Status is never shown by color alone: badges always carry text, dots sit next to titles.

## Typography

- Family: Geist (latin + cyrillic) for everything, `--font-sans`; Geist Mono `--font-mono` (unused in screens). Weights 400 / 500 / 600 only.
- Scale (Tailwind defaults): 11 px nav labels · `text-xs` 12/16 meta, badges · `text-sm` 14/20 default UI text · `text-base` 16/24 section h2, inputs on phones · `text-lg` 18/28 sheet and empty-state titles · `text-xl` 20/28 → `md:text-2xl` 24/32 page h1 (`font-semibold tracking-tight`) · `text-3xl` 30/36 key figures.

## Spacing, radius, depth, breakpoints

- Spacing base 4 px. Common: 4, 6, 8, 12, 16, 24, 32 px. Page gutter 16 px → 32 px from `md`; page content `max-w-3xl`, home `max-w-6xl`.
- Radius `--radius: 0.75rem`: `rounded-lg` 12 px (buttons, inputs, nav items), `rounded-xl` ~17 px (cards, row lists), `rounded-2xl` ~22 px (sheets), `rounded-full` (chips, pills, avatars, icon buttons).
- Depth: flat. Cards = `bg-card` + `border` or `ring-1 ring-foreground/10`, no shadow. Sticky bars = `bg-background/95 backdrop-blur`. `shadow-sm` only on the «＋» button and the selected segment; `shadow-lg` only on sheets/dialogs over a `black/30` (dark `black/60`) backdrop.
- Breakpoints: `sm` 640 (sheet → centered dialog), `md` 768 (sidebar replaces top + bottom bars), `lg` 1024 (home: 3 columns). Minimum width 320 px. Touch targets ≥ 44 px (`Button`/`Input` default; `h-11` for custom controls).
- Motion: 150 ms color/backdrop, 200 ms `ease-out` sheet slide; global `prefers-reduced-motion` override.
- Scrollbars: global thin scrollbar, `muted-foreground` 40 % thumb on a transparent track, no arrow buttons; horizontal chip rows hide it with `scrollbar-none`; sheets scroll only their body, the title and close button stay put.

---

# Part 2 — Raw sources

## `src/app/globals.css`

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

@custom-variant dark (&:is(.dark *));

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --font-sans: var(--font-sans);
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-sans);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar: var(--sidebar);
  --color-chart-5: var(--chart-5);
  --color-chart-4: var(--chart-4);
  --color-chart-3: var(--chart-3);
  --color-chart-2: var(--chart-2);
  --color-chart-1: var(--chart-1);
  --color-ring: var(--ring);
  --color-input: var(--input);
  --color-border: var(--border);
  --color-destructive: var(--destructive);
  --color-warning: var(--warning);
  --color-warning-foreground: var(--warning-foreground);
  --color-info: var(--info);
  --color-birthday: var(--birthday);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent: var(--accent);
  --color-muted-foreground: var(--muted-foreground);
  --color-muted: var(--muted);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-secondary: var(--secondary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary: var(--primary);
  --color-popover-foreground: var(--popover-foreground);
  --color-popover: var(--popover);
  --color-card-foreground: var(--card-foreground);
  --color-card: var(--card);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);
}

/*
 * Design tokens (see docs/DESIGN.md).
 * Light: warm off-white background, bright surfaces, graphite text, muted green accent.
 * Dark: deep graphite background, elevated dark surfaces, soft light text, subdued green accent.
 * Components must use these variables instead of hardcoded colors.
 * The `.dark` class is applied by the theme switcher (Phase 3).
 *
 * Status and category colors (see DESIGN.md §2):
 * - warning: attention states (expiring soon, low stock, high priority) —
 *   dots, rings, and the soft tint `bg-warning/15`;
 * - warning-foreground: text and icons in the warning tone, on surfaces and
 *   on that tint (not on solid `bg-warning`);
 * - info: reminders;
 * - birthday: birthdays in the plan and calendar (a category, not a status).
 * Light values are one step darker than dark ones so dots and rings keep 3:1
 * against the card.
 */
:root {
  --background: oklch(0.975 0.006 85);
  --foreground: oklch(0.25 0.008 260);
  --card: oklch(0.995 0.003 85);
  --card-foreground: oklch(0.25 0.008 260);
  --popover: oklch(0.995 0.003 85);
  --popover-foreground: oklch(0.25 0.008 260);
  --primary: oklch(0.48 0.07 150);
  --primary-foreground: oklch(0.985 0.005 150);
  --secondary: oklch(0.94 0.01 85);
  --secondary-foreground: oklch(0.28 0.008 260);
  --muted: oklch(0.94 0.008 85);
  --muted-foreground: oklch(0.47 0.01 260);
  --accent: oklch(0.93 0.025 150);
  --accent-foreground: oklch(0.3 0.04 150);
  --destructive: oklch(0.55 0.2 27);
  --warning: oklch(0.666 0.179 58.3);
  --warning-foreground: oklch(0.473 0.137 46.2);
  --info: oklch(0.588 0.158 242);
  --birthday: oklch(0.666 0.179 58.3);
  --border: oklch(0.89 0.01 85);
  --input: oklch(0.89 0.01 85);
  --ring: oklch(0.6 0.07 150);
  --chart-1: oklch(0.55 0.08 150);
  --chart-2: oklch(0.6 0.1 230);
  --chart-3: oklch(0.68 0.12 70);
  --chart-4: oklch(0.55 0.12 320);
  --chart-5: oklch(0.6 0.13 30);
  --radius: 0.75rem;
  --sidebar: oklch(0.96 0.007 85);
  --sidebar-foreground: oklch(0.25 0.008 260);
  --sidebar-primary: oklch(0.48 0.07 150);
  --sidebar-primary-foreground: oklch(0.985 0.005 150);
  --sidebar-accent: oklch(0.93 0.025 150);
  --sidebar-accent-foreground: oklch(0.3 0.04 150);
  --sidebar-border: oklch(0.89 0.01 85);
  --sidebar-ring: oklch(0.6 0.07 150);
}

.dark {
  --background: oklch(0.2 0.005 120);
  --foreground: oklch(0.93 0.006 85);
  --card: oklch(0.245 0.006 120);
  --card-foreground: oklch(0.93 0.006 85);
  --popover: oklch(0.245 0.006 120);
  --popover-foreground: oklch(0.93 0.006 85);
  --primary: oklch(0.72 0.07 150);
  --primary-foreground: oklch(0.2 0.02 150);
  --secondary: oklch(0.3 0.006 120);
  --secondary-foreground: oklch(0.93 0.006 85);
  --muted: oklch(0.3 0.006 120);
  --muted-foreground: oklch(0.72 0.008 85);
  --accent: oklch(0.32 0.03 150);
  --accent-foreground: oklch(0.9 0.03 150);
  --destructive: oklch(0.7 0.17 25);
  --warning: oklch(0.769 0.188 70.1);
  --warning-foreground: oklch(0.879 0.169 91.6);
  --info: oklch(0.685 0.169 237.3);
  --birthday: oklch(0.769 0.188 70.1);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.6 0.06 150);
  --chart-1: oklch(0.72 0.08 150);
  --chart-2: oklch(0.72 0.09 230);
  --chart-3: oklch(0.78 0.11 70);
  --chart-4: oklch(0.7 0.11 320);
  --chart-5: oklch(0.72 0.12 30);
  --sidebar: oklch(0.225 0.006 120);
  --sidebar-foreground: oklch(0.93 0.006 85);
  --sidebar-primary: oklch(0.72 0.07 150);
  --sidebar-primary-foreground: oklch(0.2 0.02 150);
  --sidebar-accent: oklch(0.32 0.03 150);
  --sidebar-accent-foreground: oklch(0.9 0.03 150);
  --sidebar-border: oklch(1 0 0 / 10%);
  --sidebar-ring: oklch(0.6 0.06 150);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
    /* Thin scrollbars on a transparent track instead of the platform bar
       with arrow buttons; touch devices keep their overlay scrollbars. */
    scrollbar-width: thin;
    scrollbar-color: color-mix(in oklab, var(--muted-foreground) 40%, transparent) transparent;
  }
  body {
    @apply bg-background text-foreground;
  }
  html {
    @apply font-sans;
  }
  /* iOS Safari draws date and time fields natively and sizes them by their
     content, ignoring width: 100%, so in a two-column row they overflow the
     sheet. Without the native look they take their column like other fields;
     tapping still opens the system picker. */
  @supports (-webkit-touch-callout: none) {
    input:is([type="date"], [type="time"], [type="datetime-local"], [type="month"]) {
      -webkit-appearance: none;
      appearance: none;
    }
  }
  /* iOS centers the value; other fields start at the leading edge. */
  input::-webkit-date-and-time-value {
    min-width: 0;
    text-align: start;
  }
}

/* Horizontal chip rows scroll without a visible bar: by touch, trackpad,
   Shift + wheel, and keyboard focus; the cut-off last chip shows there is more. */
@utility scrollbar-none {
  scrollbar-width: none;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

## `src/lib/theme.ts`

```ts
// Theme preference shared by the server (user_settings.theme) and the browser.
// Values match the database check constraint.
export const THEME_PREFERENCES = ["LIGHT", "DARK", "SYSTEM"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "fh-theme";
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "SYSTEM") return systemPrefersDark ? "dark" : "light";
  return preference === "DARK" ? "dark" : "light";
}

// Runs in <head> before the first paint so the page never flashes the wrong
// theme. Kept dependency-free; mirrors resolveTheme(). When storage is
// unavailable (privacy mode), it falls back to the system preference.
export const THEME_INIT_SCRIPT = `(function(){var r=document.documentElement,p="SYSTEM";try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s==="LIGHT"||s==="DARK")p=s}catch(e){p="SYSTEM"}var d=p==="DARK"||(p==="SYSTEM"&&window.matchMedia("${DARK_SCHEME_QUERY}").matches);r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"})()`;
```

## `src/components/theme/theme-store.ts`

```ts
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
```

## `src/components/theme/theme-watcher.tsx`

```tsx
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
```

## `components.json`

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "base-nova",
  "rsc": true,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/app/globals.css",
    "baseColor": "neutral",
    "cssVariables": true,
    "prefix": ""
  },
  "iconLibrary": "lucide",
  "rtl": false,
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "menuColor": "default",
  "menuAccent": "subtle",
  "registries": {}
}
```

