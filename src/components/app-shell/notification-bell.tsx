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
