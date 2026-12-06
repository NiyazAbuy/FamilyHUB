"use client";

import {
  AlarmClock,
  CalendarDays,
  Cake,
  Check,
  ListChecks,
  Lock,
  MessageSquare,
  Repeat,
} from "lucide-react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "cn";

import { SwipeRow } from "@/components/shared/swipe-row";

import { addDays } from "@/lib/inventory";
import { isClosedStatus, WEEKDAYS } from "@/lib/tasks";
import type { OccurrenceDto } from "@/server/services/events.service";
import type { ReminderDto } from "@/server/services/reminders.service";
import type { TaskSummaryDto } from "@/server/services/tasks.service";

import { eventHref, useOccurrenceTime } from "../calendar/calendar-shared";
import { PriorityBadge, useDueLabel } from "../tasks/tasks-shared";

// One entry of «План»: a task, an event occurrence or a personal reminder.
export type PlanItem =
  | { type: "task"; key: string; task: TaskSummaryDto }
  | { type: "event"; key: string; occurrence: OccurrenceDto }
  | { type: "reminder"; key: string; reminder: ReminderDto };

// Within a day: all-day events and birthdays first, then everything with a
// time in time order, then tasks without a time.
export function sortDay(items: PlanItem[]): PlanItem[] {
  const rank = (item: PlanItem): string => {
    if (item.type === "event") {
      return item.occurrence.allDay || !item.occurrence.startTime
        ? "0"
        : `1${item.occurrence.startTime}`;
    }
    if (item.type === "reminder") return `1${item.reminder.time}`;
    return item.task.dueTime ? `1${item.task.dueTime}` : "2";
  };
  return [...items].sort((a, b) => rank(a).localeCompare(rank(b)));
}

const rowLink =
  "flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg py-1.5 pr-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset";

export function PlanRow({
  item,
  today,
  showDate,
  busy,
  onComplete,
  onReminder,
  onDelete,
}: {
  item: PlanItem;
  today: string;
  // In a day section the date is in the heading; elsewhere the row shows it.
  showDate: boolean;
  busy: boolean;
  onComplete: (task: TaskSummaryDto) => void;
  onReminder: (reminder: ReminderDto) => void;
  // Swipe left to delete tasks and reminders (events have repeat scopes and
  // are deleted from their page).
  onDelete?: (item: PlanItem) => void;
}) {
  const tCommon = useTranslations("Common");
  if (item.type === "event") {
    return (
      <li>
        <EventRow occurrence={item.occurrence} />
      </li>
    );
  }
  const row =
    item.type === "task" ? (
      <TaskRow
        task={item.task}
        today={today}
        showDate={showDate}
        busy={busy}
        onComplete={() => onComplete(item.task)}
      />
    ) : (
      <ReminderRow reminder={item.reminder} onOpen={() => onReminder(item.reminder)} />
    );
  return (
    <li>
      {onDelete ? (
        <SwipeRow label={tCommon("delete")} onDelete={() => onDelete(item)}>
          {row}
        </SwipeRow>
      ) : (
        row
      )}
    </li>
  );
}

function TaskRow({
  task,
  today,
  showDate,
  busy,
  onComplete,
}: {
  task: TaskSummaryDto;
  today: string;
  showDate: boolean;
  busy: boolean;
  onComplete: () => void;
}) {
  const t = useTranslations("Tasks");
  const dueLabel = useDueLabel();
  const closed = isClosedStatus(task.status);
  const when = showDate ? dueLabel(task, today) : task.dueTime;
  const overdue = task.due === "OVERDUE";

  return (
    <div className="flex items-center gap-1 pl-1">
      {closed ? (
        <span className="flex size-11 shrink-0 items-center justify-center" aria-hidden>
          <Check className="size-4 text-muted-foreground" />
        </span>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={onComplete}
          aria-label={t("actions.completeTask", { title: task.title })}
          className="group flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
        >
          <span
            className={cn(
              "flex size-5.5 items-center justify-center rounded-full border-2 transition-colors group-hover:bg-accent",
              task.priority === "URGENT"
                ? "border-destructive/70"
                : task.priority === "HIGH"
                  ? "border-warning/80"
                  : "border-primary/60",
            )}
          >
            <Check
              aria-hidden
              className="size-3 text-primary opacity-0 transition-opacity group-hover:opacity-100"
            />
          </span>
        </button>
      )}
      <Link href={`/tasks/${task.id}`} className={rowLink}>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("break-words", closed && "text-muted-foreground line-through")}>
            {task.visibility === "PRIVATE" && (
              <Lock
                aria-label={t("private")}
                className="mr-1 inline size-3.5 align-[-1px] text-muted-foreground"
              />
            )}
            {task.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {when && <span className={cn(overdue && "font-medium text-destructive")}>{when}</span>}
            {task.status === "IN_PROGRESS" && (
              <span className="font-medium text-primary">{t("status.IN_PROGRESS")}</span>
            )}
            <PriorityBadge priority={task.priority} />
            {task.assignees.length > 0 && (
              <span className="truncate">{task.assignees.map((a) => a.name).join(", ")}</span>
            )}
            {task.checklist.total > 0 && (
              <span
                className="inline-flex items-center gap-0.5"
                title={t("checklistCount", task.checklist)}
              >
                <ListChecks aria-hidden className="size-3.5" />
                <span className="sr-only">{t("checklistCount", task.checklist)}</span>
                <span aria-hidden>
                  {task.checklist.done}/{task.checklist.total}
                </span>
              </span>
            )}
            {task.commentCount > 0 && (
              <span className="inline-flex items-center gap-0.5">
                <MessageSquare aria-hidden className="size-3.5" />
                <span className="sr-only">{t("commentCount", { count: task.commentCount })}</span>
                <span aria-hidden>{task.commentCount}</span>
              </span>
            )}
            {task.recurring && <Repeat aria-label={t("recurring")} className="size-3.5" />}
          </span>
        </span>
      </Link>
    </div>
  );
}

function EventRow({ occurrence }: { occurrence: OccurrenceDto }) {
  const t = useTranslations("Calendar");
  const time = useOccurrenceTime();
  const birthday = occurrence.kind === "BIRTHDAY";
  const Icon = birthday ? Cake : CalendarDays;
  return (
    <div className="flex items-center gap-1 pl-1">
      <span className="flex size-11 shrink-0 items-center justify-center" aria-hidden>
        <Icon className={cn("size-5", birthday ? "text-birthday" : "text-primary")} />
      </span>
      <Link href={eventHref(occurrence)} className={rowLink}>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words">
            {occurrence.visibility === "PRIVATE" && (
              <Lock
                aria-label={t("private")}
                className="mr-1 inline size-3.5 align-[-1px] text-muted-foreground"
              />
            )}
            {occurrence.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>
              {birthday
                ? occurrence.age !== null
                  ? t("age", { count: occurrence.age })
                  : t("kinds.BIRTHDAY")
                : time(occurrence)}
            </span>
            {!birthday && occurrence.age !== null && (
              <span>{t("age", { count: occurrence.age })}</span>
            )}
            {occurrence.recurring && !birthday && (
              <Repeat aria-label={t("recurring")} className="size-3.5" />
            )}
            {occurrence.participants.length > 0 && (
              <span className="truncate">
                {occurrence.participants.map((p) => p.name).join(", ")}
              </span>
            )}
          </span>
        </span>
      </Link>
    </div>
  );
}

function ReminderRow({ reminder, onOpen }: { reminder: ReminderDto; onOpen: () => void }) {
  const t = useTranslations("Reminders");
  const tPlan = useTranslations("Plan");
  const sent = reminder.status === "SENT";
  return (
    <div className="flex items-center gap-1 pl-1">
      <span className="flex size-11 shrink-0 items-center justify-center" aria-hidden>
        <AlarmClock className={cn("size-5", sent ? "text-muted-foreground" : "text-primary")} />
      </span>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("edit", { title: reminder.title })}
        className={rowLink}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("break-words", sent && "text-muted-foreground")}>
            {reminder.title}
          </span>
          <span className="text-xs text-muted-foreground">
            {tPlan("reminderMeta", { time: reminder.time })}
          </span>
        </span>
      </button>
    </div>
  );
}

// "Сегодня · среда, 2 декабря", "Завтра · четверг, 3 декабря", "пятница, 4 декабря".
export function useDayHeading() {
  const t = useTranslations("Plan");
  const format = useFormatter();
  return (day: string, today: string) => {
    const label = format.dateTime(new Date(`${day}T00:00:00Z`), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
    if (day === today) return t("todayHeading", { date: label });
    if (day === addDays(today, 1)) return t("tomorrowHeading", { date: label });
    return label;
  };
}

// Six weeks from Monday. Phones show dots for tasks, events and birthdays;
// wider screens show the first titles.
export function MonthGrid({
  from,
  month,
  today,
  selected,
  itemsOn,
  onSelect,
}: {
  from: string;
  month: string;
  today: string;
  selected: string;
  itemsOn: (day: string) => PlanItem[];
  onSelect: (day: string) => void;
}) {
  const tCalendar = useTranslations("Calendar");
  const tWeekdays = useTranslations("Tasks.recurrence.weekdays");
  const format = useFormatter();
  const days = Array.from({ length: 42 }, (_, index) => addDays(from, index));

  const titleOf = (item: PlanItem) =>
    item.type === "task"
      ? item.task.title
      : item.type === "event"
        ? item.occurrence.title
        : item.reminder.title;
  const dotClass = (item: PlanItem) =>
    item.type === "event"
      ? item.occurrence.kind === "BIRTHDAY"
        ? "bg-birthday"
        : "bg-primary"
      : item.type === "task"
        ? item.task.due === "OVERDUE"
          ? "bg-destructive"
          : "bg-foreground/50"
        : "bg-info";

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="grid grid-cols-7 border-b text-center text-xs font-medium text-muted-foreground">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1.5">
            {tWeekdays(day)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const items = sortDay(itemsOn(day));
          const inMonth = day.startsWith(month);
          const label = format.dateTime(new Date(`${day}T00:00:00Z`), {
            day: "numeric",
            month: "long",
            timeZone: "UTC",
          });
          return (
            <button
              key={day}
              type="button"
              onClick={() => onSelect(day)}
              aria-pressed={day === selected}
              aria-label={items.length > 0 ? `${label}: ${items.map(titleOf).join(", ")}` : label}
              className={cn(
                "flex min-h-12 min-w-0 flex-col items-stretch gap-0.5 border-r border-b p-1 text-left outline-none last:border-r-0 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset md:min-h-22 [&:nth-child(7n)]:border-r-0",
                !inMonth && "bg-muted/40 text-muted-foreground",
                day === selected && "bg-accent",
              )}
            >
              <span
                className={cn(
                  "flex size-7 items-center justify-center self-center rounded-full text-sm md:self-start",
                  day === today && "bg-primary font-semibold text-primary-foreground",
                )}
              >
                {Number(day.slice(8))}
              </span>
              {items.length > 0 && (
                <span className="flex justify-center gap-0.5 md:hidden" aria-hidden>
                  {items.slice(0, 3).map((item) => (
                    <span key={item.key} className={cn("size-1.5 rounded-full", dotClass(item))} />
                  ))}
                </span>
              )}
              <span className="hidden flex-col gap-0.5 md:flex" aria-hidden>
                {items.slice(0, 3).map((item) => (
                  <span key={item.key} className="flex items-center gap-1 truncate text-xs">
                    <span className={cn("size-1.5 shrink-0 rounded-full", dotClass(item))} />
                    <span className="truncate">{titleOf(item)}</span>
                  </span>
                ))}
                {items.length > 3 && (
                  <span className="px-1 text-xs text-muted-foreground">
                    {tCalendar("more", { count: items.length - 3 })}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
