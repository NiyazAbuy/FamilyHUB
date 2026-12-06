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
      data-bottom-nav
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
