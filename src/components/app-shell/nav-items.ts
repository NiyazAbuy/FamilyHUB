import {
  CalendarCheck,
  Gift,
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
  | "wishlist"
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
  { key: "wishlist", href: "/wishlists", icon: Gift },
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
