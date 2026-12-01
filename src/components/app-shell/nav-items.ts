import {
  AlarmClock,
  CalendarDays,
  History,
  House,
  ListChecks,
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
  | "tasks"
  | "calendar"
  | "reminders"
  | "inventory"
  | "finance"
  | "notes"
  | "activity"
  | "settings"
  | "family";

export type NavItem = { key: NavKey; href: string; icon: LucideIcon };

// Shown in the mobile bottom bar (plus "Ещё") and at the top of the sidebar.
export const PRIMARY_NAV: readonly NavItem[] = [
  { key: "home", href: "/", icon: House },
  { key: "shopping", href: "/shopping", icon: ShoppingCart },
  { key: "tasks", href: "/tasks", icon: ListChecks },
  { key: "calendar", href: "/calendar", icon: CalendarDays },
];

// Grouped under "Ещё" on mobile.
export const MORE_NAV: readonly NavItem[] = [
  { key: "inventory", href: "/inventory", icon: Package },
  { key: "reminders", href: "/reminders", icon: AlarmClock },
  { key: "finance", href: "/finance", icon: Wallet },
  { key: "notes", href: "/notes", icon: NotebookPen },
  { key: "activity", href: "/activity", icon: History },
  { key: "settings", href: "/settings", icon: Settings },
  { key: "family", href: "/family", icon: Users },
];

export const MORE_HREF = "/more";
export const PROFILE_HREF = "/profile";

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// "Ещё" is highlighted for its own page, its sections, and the profile.
export function isMoreSectionActive(pathname: string): boolean {
  return [MORE_HREF, PROFILE_HREF, ...MORE_NAV.map((item) => item.href)].some((href) =>
    isActivePath(pathname, href),
  );
}
