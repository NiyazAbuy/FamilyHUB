import { cn } from "cn";

import { avatarSource } from "@/lib/avatar";

import { AvatarPhoto } from "./avatar-photo";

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

// Round avatar: the Telegram photo when there is one (loaded through the image
// optimizer, see src/lib/avatar.ts), otherwise the initials. Decorative: the
// name is always shown next to it.
export function UserAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  const source = avatarSource(photoUrl);
  const letters = initials(name);
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-sm font-semibold text-accent-foreground select-none",
        className,
      )}
    >
      {source ? <AvatarPhoto key={source.src} source={source} fallback={letters} /> : letters}
    </span>
  );
}
