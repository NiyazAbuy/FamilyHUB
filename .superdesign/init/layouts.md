# Layouts — shared layout components

> Superdesign init file for Family Hub. Generated 2026-12-03 from the repository; regenerate when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`.

Every signed-in page renders inside `AppShell` via `src/app/(app)/layout.tsx`, then usually inside `PageShell`. The home page («Сегодня») uses its own wider frame (`max-w-6xl`).

## `src/app/layout.tsx`

Root layout: Geist + Geist Mono (latin, cyrillic), pre-paint theme script, theme color, next-intl provider.

```tsx
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";

import { ServiceWorkerRegister } from "@/components/shared/service-worker-register";
import { ThemeWatcher } from "@/components/theme/theme-watcher";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin", "cyrillic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");

  return {
    title: { default: t("title"), template: t("titleTemplate") },
    description: t("description"),
    applicationName: t("title"),
    appleWebApp: { capable: true, title: t("title"), statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the shell use env(safe-area-inset-*) on phones with notches.
  viewportFit: "cover",
  // sRGB values of the `--background` tokens in globals.css (light, dark).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9f6f2" },
    { media: "(prefers-color-scheme: dark)", color: "#161614" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // The theme script sets the `dark` class and color-scheme before hydration.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <ThemeWatcher />
        <ServiceWorkerRegister />
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
```

## `src/app/(app)/layout.tsx`

Signed-in route group: wraps every page in AppShell with the quick-add sheet.

```tsx
import { AppShell } from "@/components/app-shell/app-shell";

import { QuickAddSlot } from "./_quick-add/quick-add-slot";

export default function SignedInLayout({ children }: LayoutProps<"/">) {
  return <AppShell quickAdd={<QuickAddSlot />}>{children}</AppShell>;
}
```

## `src/components/app-shell/app-shell.tsx`

AppShell: desktop sidebar (brand, bell, family switcher, «Добавить», nav, account); phone sticky top bar + bottom nav; skip link; BrandLink.

```tsx
import { Leaf } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { QuickAddProvider, QuickAddSidebarButton } from "@/components/quick-add/quick-add-context";
import { ThemeSync } from "@/components/theme/theme-watcher";
import { displayName, UserAvatar } from "@/components/shared/user-avatar";

import { FamilySwitcher } from "./family-switcher";
import { NotificationBell } from "./notification-bell";
import { MobileNav, MobileNavView, SidebarNav, SidebarNavView } from "./navigation";
import { PROFILE_HREF } from "./nav-items";
import { getShellData } from "./shell-data";

export async function BrandLink({ compact = false }: { compact?: boolean }) {
  const t = await getTranslations("Common");
  return (
    <Link
      href="/"
      aria-label={compact ? t("appName") : undefined}
      className="flex min-h-11 items-center gap-2.5 rounded-lg px-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Leaf aria-hidden className="size-4.5" />
      </span>
      {!compact && <span className="text-base font-semibold tracking-tight">{t("appName")}</span>}
    </Link>
  );
}

function SkeletonBlock({ className }: { className: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-muted ${className}`} />;
}

async function ShellFamily({ className, compact }: { className?: string; compact?: boolean }) {
  const data = await getShellData();
  if (!data?.active) return null;
  return (
    <FamilySwitcher
      className={className}
      compact={compact}
      activeId={data.active.id}
      families={data.families.map((family) => ({ id: family.id, name: family.name }))}
    />
  );
}

async function ShellBell({ className }: { className?: string }) {
  const data = await getShellData();
  if (!data?.active) return null;
  return (
    <NotificationBell familyId={data.active.id} initialUnread={data.unread} className={className} />
  );
}

async function SidebarAccount() {
  const t = await getTranslations("Shell");
  const data = await getShellData();
  if (!data) return null;
  const name = displayName(data.user);

  return (
    <>
      <ThemeSync serverTheme={data.settings.theme} />
      <Link
        href={PROFILE_HREF}
        className="flex min-h-11 items-center gap-3 rounded-lg p-2 outline-none hover:bg-sidebar-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <UserAvatar name={name} photoUrl={data.user.photoUrl} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{name || t("profile")}</span>
          <span className="truncate text-xs text-muted-foreground">{t("openProfile")}</span>
        </span>
      </Link>
    </>
  );
}

async function HeaderAccount() {
  const t = await getTranslations("Shell");
  const data = await getShellData();
  if (!data) return null;
  const name = displayName(data.user);
  return (
    <Link
      href={PROFILE_HREF}
      aria-label={t("openProfile")}
      className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <UserAvatar name={name} photoUrl={data.user.photoUrl} />
    </Link>
  );
}

// The signed-in application frame: a sidebar on desktop; a top bar and a
// bottom navigation bar on mobile (docs/DESIGN.md §4). `quickAdd` is the add
// sheet opened by «＋» (rendered by the app routes).
export async function AppShell({
  children,
  quickAdd,
}: {
  children: ReactNode;
  quickAdd?: ReactNode;
}) {
  const t = await getTranslations("Shell");

  return (
    <QuickAddProvider>
      <div className="flex min-h-dvh flex-1">
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t("skipToContent")}
        </a>

        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-5 border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground md:flex">
          <div className="flex items-center justify-between gap-2">
            <BrandLink />
            <Suspense fallback={<SkeletonBlock className="size-11 rounded-full" />}>
              <ShellBell />
            </Suspense>
          </div>
          <Suspense fallback={<SkeletonBlock className="h-14" />}>
            <ShellFamily className="px-1" />
          </Suspense>
          <Suspense fallback={<SkeletonBlock className="h-11" />}>
            <QuickAddSidebarButton />
          </Suspense>
          <Suspense fallback={<SidebarNavView pathname="" />}>
            <SidebarNav />
          </Suspense>
          <div className="border-t border-sidebar-border pt-3">
            <Suspense fallback={<SkeletonBlock className="h-13" />}>
              <SidebarAccount />
            </Suspense>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 px-3 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden">
            <BrandLink compact />
            <Suspense fallback={<SkeletonBlock className="h-9 flex-1" />}>
              <ShellFamily className="flex-1" compact />
            </Suspense>
            <Suspense fallback={<SkeletonBlock className="size-9 rounded-full" />}>
              <ShellBell />
            </Suspense>
            <Suspense fallback={<SkeletonBlock className="size-9 rounded-full" />}>
              <HeaderAccount />
            </Suspense>
          </header>

          <main
            id="main"
            tabIndex={-1}
            className="flex flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] outline-none md:pb-0"
          >
            {children}
          </main>
        </div>

        <Suspense fallback={<MobileNavView pathname="" />}>
          <MobileNav />
        </Suspense>
        {quickAdd && <Suspense fallback={null}>{quickAdd}</Suspense>}
      </div>
    </QuickAddProvider>
  );
}
```

## `src/components/app-shell/navigation.tsx`

SidebarNav / MobileNav: sidebar links and the 5-column bottom bar with the central «＋».

```tsx
"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { cn } from "cn";

import { QuickAddNavButton } from "@/components/quick-add/quick-add-context";

import {
  isItemActive,
  isMoreSectionActive,
  MORE_HREF,
  MORE_NAV,
  PRIMARY_NAV,
  type NavItem,
} from "./nav-items";

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
  const t = useTranslations("Nav");
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors outline-none",
          "focus-visible:ring-3 focus-visible:ring-ring/50",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
        )}
      >
        <Icon aria-hidden className="size-5 shrink-0" strokeWidth={active ? 2.25 : 1.75} />
        <span className="truncate">{t(item.key)}</span>
      </Link>
    </li>
  );
}

// The pathname is read in a separate component so the navigation can render
// (without a highlighted item) inside a Suspense fallback on dynamic routes.
export function SidebarNav() {
  return <SidebarNavView pathname={usePathname()} />;
}

export function SidebarNavView({ pathname }: { pathname: string }) {
  const t = useTranslations("Nav");

  return (
    <nav aria-label={t("mainLabel")} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      <ul className="flex flex-col gap-0.5">
        {PRIMARY_NAV.map((item) => (
          <SidebarLink key={item.key} item={item} active={isItemActive(pathname, item)} />
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <p className="px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t("moreGroup")}
        </p>
        <ul className="flex flex-col gap-0.5">
          {MORE_NAV.map((item) => (
            <SidebarLink key={item.key} item={item} active={isItemActive(pathname, item)} />
          ))}
        </ul>
      </div>
    </nav>
  );
}

export function MobileNav() {
  return <MobileNavView pathname={usePathname()} />;
}

export function MobileNavView({ pathname }: { pathname: string }) {
  const t = useTranslations("Nav");

  const link = (item: { key: string; href: string; icon: NavItem["icon"]; active: boolean }) => {
    const Icon = item.icon;
    return (
      <li key={item.key} className="min-w-0">
        <Link
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex h-16 flex-col items-center justify-center gap-1 px-0.5 text-[11px] leading-none font-medium outline-none",
            "focus-visible:bg-muted",
            item.active ? "text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span
            className={cn(
              "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
              item.active && "bg-accent",
            )}
          >
            <Icon aria-hidden className="size-5" strokeWidth={item.active ? 2.25 : 1.75} />
          </span>
          <span className="max-w-full truncate">{t(item.key as Parameters<typeof t>[0])}</span>
        </Link>
      </li>
    );
  };
  const primary = PRIMARY_NAV.map((item) => ({ ...item, active: isItemActive(pathname, item) }));
  const more = {
    key: "more",
    href: MORE_HREF,
    icon: Ellipsis,
    active: isMoreSectionActive(pathname),
  };

  // Главная · Покупки · ＋ · План · Ещё
  return (
    <nav
      aria-label={t("mainLabel")}
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 items-center">
        {primary.slice(0, 2).map(link)}
        <li className="flex justify-center">
          <QuickAddNavButton pathname={pathname} />
        </li>
        {primary.slice(2).map(link)}
        {link(more)}
      </ul>
    </nav>
  );
}
```

## `src/components/app-shell/nav-items.ts`

Navigation structure: primary items (Сегодня, Покупки, План), «Ещё» items, active-path rules.

```ts
import {
  CalendarCheck,
  History,
  Sun,
  NotebookPen,
  Package,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

// Navigation structure from docs/DESIGN.md §4. Labels live in messages under `Nav.<key>`.
export type NavKey =
  | "home"
  | "shopping"
  | "plan"
  | "inventory"
  | "finance"
  | "notes"
  | "activity"
  | "settings"
  | "family";

// `also` lists other paths that belong to the section (old addresses and
// detail pages), so the section stays highlighted on them.
export type NavItem = { key: NavKey; href: string; icon: LucideIcon; also?: readonly string[] };

// Shown in the mobile bottom bar (around the «＋» button, plus «Ещё») and at
// the top of the sidebar.
export const PRIMARY_NAV: readonly NavItem[] = [
  { key: "home", href: "/", icon: Sun },
  { key: "shopping", href: "/shopping", icon: ShoppingCart },
  {
    key: "plan",
    href: "/plan",
    icon: CalendarCheck,
    also: ["/tasks", "/calendar", "/reminders"],
  },
];

// Grouped under "Ещё" on mobile.
export const MORE_NAV: readonly NavItem[] = [
  { key: "inventory", href: "/inventory", icon: Package },
  { key: "finance", href: "/finance", icon: Wallet },
  { key: "notes", href: "/notes", icon: NotebookPen },
  { key: "activity", href: "/activity", icon: History },
  { key: "family", href: "/family", icon: Users },
  { key: "settings", href: "/settings", icon: Settings },
];

export const MORE_HREF = "/more";
export const PROFILE_HREF = "/profile";

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isItemActive(pathname: string, item: NavItem): boolean {
  return [item.href, ...(item.also ?? [])].some((href) => isActivePath(pathname, href));
}

// "Ещё" is highlighted for its own page, its sections, and the profile.
export function isMoreSectionActive(pathname: string): boolean {
  return [MORE_HREF, PROFILE_HREF, ...MORE_NAV.map((item) => item.href)].some((href) =>
    isActivePath(pathname, href),
  );
}
```

## `src/components/app-shell/family-switcher.tsx`

Active family label, or a native select when the user has several families.

```tsx
"use client";

import { ChevronsUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";

import { cn } from "cn";

import { apiRequest, errorCodeOf, type ClientErrorCode } from "@/lib/api/client";

type FamilyOption = { id: string; name: string };

// Shows the active family; with several families it becomes a native select,
// which is accessible and works well on touch devices.
export function FamilySwitcher({
  activeId,
  families,
  className,
  compact = false,
}: {
  activeId: string;
  families: FamilyOption[];
  className?: string;
  // In the mobile top bar the label is visually hidden to save space.
  compact?: boolean;
}) {
  const t = useTranslations("Shell");
  const tErrors = useTranslations("Errors");
  const router = useRouter();
  const selectId = useId();
  const [selected, setSelected] = useState(activeId);
  const [error, setError] = useState<ClientErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const active = families.find((family) => family.id === activeId);

  if (families.length < 2) {
    return (
      <div className={cn("min-w-0", className)}>
        <p className={cn("text-xs text-muted-foreground", compact && "sr-only")}>
          {t("familyLabel")}
        </p>
        <p className="truncate text-sm font-semibold">{active?.name}</p>
      </div>
    );
  }

  async function onChange(familyId: string) {
    const previous = selected;
    setSelected(familyId);
    setSaving(true);
    setError(null);
    try {
      await apiRequest("/session/active-family", { method: "PUT", body: { familyId } });
      startTransition(() => router.refresh());
    } catch (err) {
      setSelected(previous);
      setError(errorCodeOf(err));
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || refreshing;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={selectId}
        className={cn("text-xs text-muted-foreground", compact && "sr-only")}
      >
        {t("familyLabel")}
      </label>
      <div className="relative">
        <select
          id={selectId}
          value={selected}
          disabled={busy}
          aria-busy={busy}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-input bg-background pr-9 pl-3 text-sm font-semibold outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
        >
          {families.map((family) => (
            <option key={family.id} value={family.id}>
              {family.name}
            </option>
          ))}
        </select>
        <ChevronsUpDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {tErrors(error)}
        </p>
      )}
    </div>
  );
}
```

## `src/components/app-shell/notification-bell.tsx`

Bell link with unread count badge, refreshed by realtime events.

```tsx
"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { apiRequest } from "@/lib/api/client";

// Fired by the notifications page after marking items read.
export const NOTIFICATIONS_CHANGED = "familyhub:notifications-changed";

export function NotificationBell({
  familyId,
  initialUnread,
  className,
}: {
  familyId: string;
  initialUnread: number;
  className?: string;
}) {
  const t = useTranslations("Notifications");
  const [unread, setUnread] = useState(initialUnread);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<{ unread: number }>("/me/notifications");
      setUnread(data.unread);
    } catch {
      // The badge is a hint; a failed refresh keeps the last known count.
      return;
    }
  }, []);

  useEffect(() => {
    const onChanged = () => void refresh();
    window.addEventListener(NOTIFICATIONS_CHANGED, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChanged);
  }, [refresh]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "notification") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  return (
    <Link
      href="/notifications"
      aria-label={unread > 0 ? t("bellUnread", { count: unread }) : t("bellLabel")}
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <Bell aria-hidden className="size-5" />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[0.6875rem] leading-5 font-semibold text-white tabular-nums"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
```

## `src/components/app-shell/shell-data.ts`

Server data for the shell (user, families, settings, unread count).

```ts
import "server-only";

import { cache } from "react";

import { getActiveFamilyForUser } from "@/server/auth/page-auth";
import { getCurrentAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getUnreadCount } from "@/server/services/notifications.service";
import { getSettings } from "@/server/services/settings.service";

// Everything the shell needs, loaded once per request and shared by the
// separate Suspense boundaries (sidebar, mobile header). Pages enforce
// authentication themselves; the shell renders nothing for anonymous users.
export const getShellData = cache(async () => {
  const auth = await getCurrentAuth();
  if (!auth) return null;
  const [{ active, families }, settings, unread] = await Promise.all([
    getActiveFamilyForUser(auth.user.id),
    getSettings(getDb(), auth.user.id),
    getUnreadCount(getDb(), auth.user.id),
  ]);
  return { user: auth.user, active, families, settings, unread };
});
```

## `src/components/quick-add/quick-add-context.tsx`

Quick-add provider and the two openers: round «＋» in the bottom bar, «Добавить» in the sidebar.

```tsx
"use client";

import { Plus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { cn } from "cn";

import { kindForPath, type QuickAddKind } from "./quick-add-kind";

export { QUICK_ADD_KINDS, type QuickAddKind } from "./quick-add-kind";

type QuickAddState = { open: boolean; kind: QuickAddKind };

type QuickAddContextValue = {
  state: QuickAddState;
  openQuickAdd: (kind: QuickAddKind) => void;
  setOpen: (open: boolean) => void;
  setKind: (kind: QuickAddKind) => void;
};

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

// The «＋» button opens one add sheet from every screen (docs/DESIGN.md §7).
// The provider wraps the shell; the sheet itself is rendered by
// QuickAddHost once the active family is known.
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<QuickAddState>({ open: false, kind: "item" });
  const value = useMemo<QuickAddContextValue>(
    () => ({
      state,
      openQuickAdd: (kind) => setState({ open: true, kind }),
      setOpen: (open) => setState((current) => ({ ...current, open })),
      setKind: (kind) => setState((current) => ({ ...current, kind })),
    }),
    [state],
  );
  return <QuickAddContext value={value}>{children}</QuickAddContext>;
}

export function useQuickAdd(): QuickAddContextValue {
  const context = useContext(QuickAddContext);
  if (!context) throw new Error("useQuickAdd must be used inside QuickAddProvider");
  return context;
}

// The round button in the middle of the mobile bottom bar. The pathname comes
// from the navigation, which also renders without one inside a Suspense fallback.
export function QuickAddNavButton({ pathname }: { pathname: string }) {
  const t = useTranslations("Nav");
  const { openQuickAdd } = useQuickAdd();
  return (
    <button
      type="button"
      onClick={() => openQuickAdd(kindForPath(pathname))}
      aria-label={t("add")}
      className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95"
    >
      <Plus aria-hidden className="size-6" strokeWidth={2.25} />
    </button>
  );
}

// The "Добавить" button at the top of the desktop sidebar.
export function QuickAddSidebarButton({ className }: { className?: string }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const { openQuickAdd } = useQuickAdd();
  return (
    <button
      type="button"
      onClick={() => openQuickAdd(kindForPath(pathname))}
      className={cn(
        "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <Plus aria-hidden className="size-4.5" strokeWidth={2.25} />
      {t("add")}
    </button>
  );
}
```

## `src/app/(app)/_quick-add/quick-add-slot.tsx`

Mounts the quick-add sheet host (src/app/(app)/_quick-add/quick-add-host.tsx, 600 lines, not copied).

```tsx
import { getShellData } from "@/components/app-shell/shell-data";

import { QuickAddHost } from "./quick-add-host";

// Renders the add sheet once the active family is known; nothing for users
// without a family (onboarding) or anonymous visitors.
export async function QuickAddSlot() {
  const data = await getShellData();
  if (!data?.active) return null;
  return (
    <QuickAddHost
      familyId={data.active.id}
      timeZone={data.active.timezone}
      currentUserId={data.user.id}
    />
  );
}
```

## `src/components/shared/page-shell.tsx`

PageShell / PageHeader (max-w-3xl content frame with h1 and actions), PublicPageShell (login, onboarding, invite), LoadingState.

```tsx
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { BrandLink } from "@/components/app-shell/app-shell";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h1 className="text-xl font-semibold tracking-tight text-balance md:text-2xl">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

// Content frame for pages inside the application shell. Compact on phones:
// content starts right under a short heading (docs/DESIGN.md §10).
export function PageShell({
  title,
  description,
  actions,
  back,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  // A back link shown above the heading.
  back?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-4 md:gap-6 md:px-8 md:py-8">
      {back && <div className="-mb-2 md:-mb-4">{back}</div>}
      <PageHeader title={title} description={description} actions={actions} />
      {children}
    </div>
  );
}

// Frame for pages outside the shell: login, onboarding, invitations.
export function PublicPageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-5 md:py-10">
      <BrandLink />
      <main className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {children}
      </main>
    </div>
  );
}

export async function LoadingState({ label }: { label?: string }) {
  const t = await getTranslations("Common");
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label ?? t("loading")}</span>
      <div aria-hidden className="h-24 animate-pulse rounded-xl bg-muted" />
      <div aria-hidden className="h-24 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
```

