export const QUICK_ADD_KINDS = ["item", "task", "event", "reminder"] as const;
export type QuickAddKind = (typeof QUICK_ADD_KINDS)[number];

// What the user most likely wants to add from the current screen.
export function kindForPath(pathname: string): QuickAddKind {
  if (pathname.startsWith("/calendar")) return "event";
  if (pathname.startsWith("/reminders")) return "reminder";
  if (pathname === "/plan" || pathname.startsWith("/plan/") || pathname.startsWith("/tasks")) {
    return "task";
  }
  return "item";
}
