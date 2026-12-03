"use client";

import {
  AlarmClock,
  BellOff,
  CalendarDays,
  CircleAlert,
  ListChecks,
  ShoppingCart,
  Sun,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { cn } from "cn";

import { NOTIFICATIONS_CHANGED } from "@/components/app-shell/notification-bell";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { NotificationDto } from "@/server/services/notifications.service";

import { ErrorText } from "../shopping/shopping-shared";

const ICONS = {
  TASK_ASSIGNED: UserPlus,
  TASK_DUE_SOON: ListChecks,
  EVENT_REMINDER: CalendarDays,
  REMINDER: AlarmClock,
  TASK_OVERDUE: CircleAlert,
  SHOPPING_ADDED: ShoppingCart,
  DAILY_DIGEST: Sun,
} as const;

export function NotificationsView({
  initial,
}: {
  initial: { unread: number; items: NotificationDto[] };
}) {
  const t = useTranslations("Notifications");
  const tErrors = useTranslations("Errors");
  const format = useFormatter();
  const [items, setItems] = useState(initial.items);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function markRead(ids?: string[]) {
    setError(null);
    try {
      await apiRequest("/me/notifications/read", { method: "POST", body: ids ? { ids } : {} });
      setItems((current) =>
        current.map((item) => (!ids || ids.includes(item.id) ? { ...item, read: true } : item)),
      );
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      setError(tErrors(errorCodeOf(err)));
    }
  }

  const unread = items.filter((item) => !item.read).length;

  if (items.length === 0) {
    return (
      <EmptyState icon={BellOff} title={t("emptyTitle")} description={t("emptyDescription")} />
    );
  }

  return (
    <>
      {unread > 0 && (
        <Button
          variant="outline"
          className="h-11 self-start px-4"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            await markRead();
            setPending(false);
          }}
        >
          {t("markAllRead")}
        </Button>
      )}
      <ErrorText message={error} />
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {items.map((item) => {
          const Icon = ICONS[item.type];
          return (
            <li key={item.id}>
              <Link
                href={item.link ?? "/"}
                onClick={() => {
                  if (!item.read) void markRead([item.id]);
                }}
                className={cn(
                  "flex min-h-16 items-start gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  !item.read && "bg-primary/5",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                    item.read ? "bg-muted text-muted-foreground" : "bg-primary/15 text-primary",
                  )}
                >
                  <Icon aria-hidden className="size-4.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium">{t(`types.${item.type}`)}</span>
                    {!item.read && (
                      <span className="rounded-full bg-primary px-1.5 py-px text-[0.6875rem] font-semibold text-primary-foreground">
                        {t("unread")}
                      </span>
                    )}
                  </span>
                  <span className={cn("break-words", !item.read && "font-medium")}>
                    {item.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {item.occursAt
                      ? format.dateTime(new Date(item.occursAt), {
                          day: "numeric",
                          month: "long",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : format.dateTime(new Date(item.createdAt), {
                          day: "numeric",
                          month: "long",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
