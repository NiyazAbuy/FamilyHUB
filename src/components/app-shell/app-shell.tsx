import { ToastProvider } from "@/components/shared/undo-toast";

import { KeyboardWatcher } from "./keyboard-watcher";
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
      <ToastProvider>
        <KeyboardWatcher />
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
      </ToastProvider>
    </QuickAddProvider>
  );
}
