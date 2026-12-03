"use client";

import { ChevronRight, Clock, PartyPopper, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import { daysBetween } from "@/lib/calendar";
import type { OccurrenceDto } from "@/server/services/events.service";
import type { ReminderDto } from "@/server/services/reminders.service";
import type { ShoppingItemDto } from "@/server/services/shopping.service";
import type { TaskSummaryDto } from "@/server/services/tasks.service";

import { PlanRow, sortDay, type PlanItem } from "./plan/plan-rows";
import { ErrorText, useQuantityFormatter } from "./shopping/shopping-shared";
import { useTaskErrorMessage } from "./tasks/tasks-shared";

const IMPORTANT_MAX = 8;
const UPCOMING_MAX = 6;
const TO_BUY_MAX = 12;

type ShoppingSummary = { id: string; title: string; items: ShoppingItemDto[] };

// What needs attention: overdue and today's tasks, urgent tasks of the next
// week (or without a date), today's events and today's reminders.
function importantItems(
  today: string,
  tasks: TaskSummaryDto[],
  occurrences: OccurrenceDto[],
  reminders: ReminderDto[],
): PlanItem[] {
  const weekAhead = (date: string | null) => !date || daysBetween(today, date) <= 7;
  const pressing = tasks.filter(
    (task) =>
      task.due === "OVERDUE" ||
      task.dueDate === today ||
      ((task.priority === "URGENT" || task.priority === "HIGH") && weekAhead(task.dueDate)),
  );
  const overdue = pressing.filter((task) => task.due === "OVERDUE");
  const rest = pressing.filter((task) => task.due !== "OVERDUE");
  const todayItems: PlanItem[] = [
    ...occurrences
      .filter((o) => o.startDate <= today && o.endDate >= today)
      .map((occurrence) => ({
        type: "event" as const,
        key: `e-${occurrence.eventId}-${occurrence.occurrenceDate}`,
        occurrence,
      })),
    ...rest
      .filter((task) => task.dueDate === today)
      .map((task) => ({ type: "task" as const, key: `t-${task.id}`, task })),
    ...reminders
      .filter((reminder) => reminder.status === "ACTIVE" && reminder.date === today)
      .map((reminder) => ({ type: "reminder" as const, key: `r-${reminder.id}`, reminder })),
  ];
  const urgentLater = rest
    .filter((task) => task.dueDate !== today)
    .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "URGENT" ? -1 : 1));
  return [
    ...overdue.map((task) => ({ type: "task" as const, key: `t-${task.id}`, task })),
    ...sortDay(todayItems),
    ...urgentLater.map((task) => ({ type: "task" as const, key: `t-${task.id}`, task })),
  ];
}

export function TodayView({
  familyId,
  familyName,
  today,
  tasks,
  occurrences,
  reminders,
  shoppingList,
  expiringCount,
  memberCount,
}: {
  familyId: string;
  familyName: string;
  today: string;
  tasks: TaskSummaryDto[];
  occurrences: OccurrenceDto[];
  reminders: ReminderDto[];
  shoppingList: ShoppingSummary | null;
  expiringCount: number;
  memberCount: number;
}) {
  const t = useTranslations("HomePage");
  const tTasks = useTranslations("Tasks");
  const router = useRouter();
  const taskError = useTaskErrorMessage();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Changes by other family members re-render the page on the server; several
  // signals in a row cause one refresh.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefresh = () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 300);
  };
  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );
  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (
        ["task", "event", "reminder", "shopping_item", "shopping_list", "inventory"].includes(
          event.entity,
        )
      ) {
        scheduleRefresh();
      }
    },
    onReconnect: scheduleRefresh,
  });

  async function complete(task: TaskSummaryDto) {
    setBusyId(task.id);
    setError(null);
    try {
      await apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: { version: task.version, status: "COMPLETED" },
      });
      setNotice(tTasks("actions.completed", { title: task.title }));
      router.refresh();
    } catch (err) {
      setError(taskError(err));
      if (errorCodeOf(err) === "CONFLICT") router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const important = importantItems(today, tasks, occurrences, reminders);
  const upcoming = occurrences
    .filter((o) => o.startDate > today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .slice(0, UPCOMING_MAX);
  const overdueCount = tasks.filter((task) => task.due === "OVERDUE").length;
  const todayCount = tasks.filter(
    (task) => task.dueDate === today && task.due !== "OVERDUE",
  ).length;
  const toBuy = shoppingList?.items ?? [];

  const summary = [
    overdueCount > 0 && {
      key: "overdue",
      href: "/plan",
      label: t("summary.overdue", { count: overdueCount }),
      tone: "danger" as const,
    },
    todayCount > 0 && {
      key: "today",
      href: "/plan",
      label: t("summary.today", { count: todayCount }),
    },
    toBuy.length > 0 && {
      key: "toBuy",
      href: "/shopping",
      label: t("summary.toBuy", { count: toBuy.length }),
    },
    expiringCount > 0 && {
      key: "expiring",
      href: "/inventory/expiring",
      label: t("summary.expiring", { count: expiringCount }),
      tone: "warning" as const,
    },
  ].filter(Boolean) as Array<{
    key: string;
    href: string;
    label: string;
    tone?: "danger" | "warning";
  }>;

  const nothing = important.length === 0 && upcoming.length === 0 && toBuy.length === 0;

  return (
    <>
      {summary.length > 0 && (
        <nav aria-label={t("summary.label")} className="-mx-1 scrollbar-none overflow-x-auto px-1">
          <ul className="flex gap-1.5">
            {summary.map((chip) => (
              <li key={chip.key} className="shrink-0">
                <Link
                  href={chip.href}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    chip.tone === "danger"
                      ? "bg-destructive/10 text-destructive"
                      : chip.tone === "warning"
                        ? "bg-warning/15 text-warning-foreground"
                        : "bg-muted text-foreground",
                  )}
                >
                  {chip.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <ErrorText message={error} />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      {nothing ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-10 text-center">
          <PartyPopper aria-hidden className="size-8 text-primary" />
          <h2 className="text-lg font-semibold">{t("allClearTitle")}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{t("allClearDescription")}</p>
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {important.length > 0 && (
            <Block
              title={t("important")}
              tone="danger"
              link={
                important.length > IMPORTANT_MAX
                  ? {
                      href: "/plan",
                      label: t("morePlan", { count: important.length - IMPORTANT_MAX }),
                    }
                  : { href: "/plan", label: t("openPlan") }
              }
            >
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {important.slice(0, IMPORTANT_MAX).map((item) => (
                  <PlanRow
                    key={item.key}
                    item={item}
                    today={today}
                    showDate={item.type === "task" && item.task.dueDate !== today}
                    busy={item.type === "task" && busyId === item.task.id}
                    onComplete={(task) => void complete(task)}
                    onReminder={() => router.push("/plan")}
                  />
                ))}
              </ul>
            </Block>
          )}

          {upcoming.length > 0 && (
            <Block
              title={t("upcoming")}
              link={{ href: "/plan?view=month", label: t("openCalendar") }}
            >
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {upcoming.map((occurrence) => (
                  <UpcomingRow
                    key={`${occurrence.eventId}-${occurrence.occurrenceDate}`}
                    occurrence={occurrence}
                    today={today}
                  />
                ))}
              </ul>
            </Block>
          )}

          {toBuy.length > 0 && shoppingList && (
            <Block
              title={t("toBuy", { count: toBuy.length })}
              link={{ href: "/shopping", label: shoppingList.title }}
            >
              <ToBuy items={toBuy} />
            </Block>
          )}
        </div>
      )}

      {memberCount === 1 && (
        <Link
          href="/family"
          className="flex min-h-12 items-center gap-3 rounded-xl border border-dashed px-4 py-2 text-sm outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <UserPlus aria-hidden className="size-5 shrink-0 text-primary" />
          <span className="flex-1">{t("inviteHint", { name: familyName })}</span>
          <span className="font-medium text-primary">{t("invite")}</span>
        </Link>
      )}
    </>
  );
}

function Block({
  title,
  tone,
  link,
  children,
}: {
  title: string;
  tone?: "danger";
  link: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h2
          className={cn(
            "text-sm font-semibold",
            tone === "danger" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {title}
        </h2>
        <Link
          href={link.href}
          className="inline-flex min-h-8 min-w-0 items-center gap-0.5 rounded text-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="truncate">{link.label}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      </div>
      {children}
    </section>
  );
}

// "Завтра", "Послезавтра", "Через 5 дней" or "18 декабря".
function useWhen() {
  const t = useTranslations("HomePage.when");
  const format = useFormatter();
  return (date: string, today: string) => {
    const days = daysBetween(today, date);
    if (days === 1) return t("tomorrow");
    if (days === 2) return t("dayAfterTomorrow");
    if (days <= 6) return t("inDays", { count: days });
    return format.dateTime(new Date(`${date}T00:00:00Z`), {
      weekday: "short",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
  };
}

function UpcomingRow({ occurrence, today }: { occurrence: OccurrenceDto; today: string }) {
  const tCalendar = useTranslations("Calendar");
  const when = useWhen();
  const birthday = occurrence.kind === "BIRTHDAY";
  return (
    <li>
      <Link
        href={`/calendar/events/${occurrence.eventId}?date=${occurrence.occurrenceDate}`}
        className="flex min-h-12 items-center gap-3 px-3 py-1.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span
          aria-hidden
          className={cn("h-8 w-1 shrink-0 rounded-full", birthday ? "bg-birthday" : "bg-primary")}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="break-words">{occurrence.title}</span>
          <span className="text-xs text-muted-foreground">
            {birthday
              ? occurrence.age !== null
                ? tCalendar("age", { count: occurrence.age })
                : tCalendar("kinds.BIRTHDAY")
              : occurrence.allDay
                ? tCalendar("allDay")
                : occurrence.startTime}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
          <Clock aria-hidden className="size-3.5" />
          {when(occurrence.startDate, today)}
        </span>
      </Link>
    </li>
  );
}

function ToBuy({ items }: { items: ShoppingItemDto[] }) {
  const t = useTranslations("HomePage");
  const formatQuantity = useQuantityFormatter();
  return (
    <Link
      href="/shopping"
      aria-label={t("openShopping")}
      className="flex flex-wrap gap-1.5 rounded-xl border bg-card p-3 outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {items.slice(0, TO_BUY_MAX).map((item) => (
        <span key={item.id} className="rounded-full border px-2.5 py-0.5 text-sm">
          {item.name}
          {(item.quantity !== "1" || item.unit) && (
            <span className="text-muted-foreground">
              {" "}
              {formatQuantity(item.quantity, item.unit)}
            </span>
          )}
        </span>
      ))}
      {items.length > TO_BUY_MAX && (
        <span className="px-1 py-0.5 text-sm text-muted-foreground">
          {t("moreItems", { count: items.length - TO_BUY_MAX })}
        </span>
      )}
    </Link>
  );
}
