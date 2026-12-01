import { cn } from "cn";

export function displayName(user: {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || "";
}

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

// Initials avatar. Telegram photos are not loaded yet (they need an image
// proxy or remote image configuration; see docs/DESIGN.md).
export function UserAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground select-none",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
