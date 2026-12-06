"use client";

import { CalendarCheck, ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import { firstOfMonth, PLAN_FEED_DAYS, rangeFor, shiftMonth } from "@/lib/calendar";
import { addDays } from "@/lib/inventory";
import { TASK_PRIORITIES, type TaskPriority } from "@/lib/tasks";
import type { OccurrenceDto } from "@/server/services/events.service";
import type { MemberDto } from "@/server/services/families.service";
import type { ReminderDto } from "@/server/services/reminders.service";
import type {
  TaskListDto,
  TaskStatusFilter,
  TaskSummaryDto,
} from "@/server/services/tasks.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";
import { memberName, useTaskErrorMessage } from "../tasks/tasks-shared";

import { useToast } from "@/components/shared/undo-toast";

import { MonthGrid, PlanRow, sortDay, useDayHeading, type PlanItem } from "./plan-rows";
import { ReminderForm, useReminderError } from "./reminder-shared";

const FEED_DAYS = PLAN_FEED_DAYS;

type Mode = "feed" | "month";
type Chip = "all" | "mine" | "tasks" | "events";
const CHIPS: Chip[] = ["all", "mine", "tasks", "events"];
const STATUS_FILTERS: TaskStatusFilter[] = ["open", "completed", "cancelled", "all"];

type TaskFilters = {
  status: TaskStatusFilter;
  priority: TaskPriority | "";
  assigneeId: string;
  query: string;
  privateOnly: boolean;
};
const NO_FILTERS: TaskFilters = {
  status: "open",
  priority: "",
  assigneeId: "",
  query: "",
  privateOnly: false,
};

function tasksQuery(chip: Chip, filters: TaskFilters) {
  const view = chip === "mine" ? "mine" : filters.privateOnly ? "private" : "all";
  const params = new URLSearchParams({ view, status: filters.status });
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
  if (filters.query.trim()) params.set("query", filters.query.trim());
  return params.toString();
}

function activeFilterCount(filters: TaskFilters) {
  return [
    filters.status !== "open",
    filters.priority !== "",
    filters.assigneeId !== "",
    filters.query.trim() !== "",
    filters.privateOnly,
  ].filter(Boolean).length;
}

function onDay(occurrences: OccurrenceDto[], day: string) {
  return occurrences.filter((o) => o.startDate <= day && o.endDate >= day);
}

export function PlanView({
  familyId,
  currentUserId,
  members,
  initialMode,
  initialTasks,
  initialToday,
  initialOccurrences,
  initialReminders,
}: {
  familyId: string;
  currentUserId: string;
  members: MemberDto[];
  initialMode: Mode;
  initialTasks: TaskListDto;
  initialToday: string;
  initialOccurrences: OccurrenceDto[];
  initialReminders: ReminderDto[];
}) {
  const t = useTranslations("Plan");
  const tTasks = useTranslations("Tasks");
  const tCalendar = useTranslations("Calendar");
  const format = useFormatter();
  const taskError = useTaskErrorMessage();
  const dayHeading = useDayHeading();

  const [mode, setMode] = useState<Mode>(initialMode);
  const [chip, setChip] = useState<Chip>("all");
  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tasks, setTasks] = useState(initialTasks);
  const [today, setToday] = useState(initialToday);
  const [occurrences, setOccurrences] = useState(initialOccurrences);
  const [reminders, setReminders] = useState(initialReminders);
  const [feedDays, setFeedDays] = useState(FEED_DAYS);
  const [cursor, setCursor] = useState(initialToday);
  const [selected, setSelected] = useState(initialToday);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReminderDto | null>(null);
  // Swiped away, waiting for the «Отменить» toast to close.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const showToast = useToast();
  const tPlanList = useTranslations("Plan");

  const range =
    mode === "month"
      ? rangeFor("month", cursor)
      : { from: today, to: addDays(today, feedDays - 1) };

  // The message helper is a new function on every render; keep it out of the
  // loaders' dependencies so they change only with what they load.
  const taskErrorRef = useRef(taskError);
  useEffect(() => {
    taskErrorRef.current = taskError;
  });
  const showError = useCallback((err: unknown) => setError(taskErrorRef.current(err)), []);

  // Only the latest request may update the list: a slower answer for old
  // filters (e.g. a realtime refresh) must not replace a newer one.
  const tasksRequest = useRef(0);
  const refreshTasks = useCallback(async () => {
    const request = ++tasksRequest.current;
    try {
      const next = await apiRequest<TaskListDto>(
        `/families/${familyId}/tasks?${tasksQuery(chip, filters)}`,
      );
      if (request !== tasksRequest.current) return;
      setTasks(next);
      setError(null);
    } catch (err) {
      if (request === tasksRequest.current) showError(err);
    }
  }, [familyId, chip, filters, showError]);

  const eventsRequest = useRef(0);
  const refreshEvents = useCallback(async () => {
    const request = ++eventsRequest.current;
    try {
      const data = await apiRequest<{ today: string; occurrences: OccurrenceDto[] }>(
        `/families/${familyId}/calendar-events?from=${range.from}&to=${range.to}`,
      );
      if (request !== eventsRequest.current) return;
      setOccurrences(data.occurrences);
      setToday(data.today);
    } catch (err) {
      showError(err);
    }
  }, [familyId, range.from, range.to, showError]);

  const refreshReminders = useCallback(async () => {
    try {
      setReminders(await apiRequest<ReminderDto[]>(`/families/${familyId}/reminders`));
    } catch (err) {
      showError(err);
    }
  }, [familyId, showError]);

  // Refetch tasks when the chip or filters change; typing is debounced.
  useEffect(() => {
    const timer = setTimeout(() => void refreshTasks(), 250);
    return () => clearTimeout(timer);
  }, [refreshTasks]);

  // Refetch events whenever the visible range changes.
  useEffect(() => {
    const timer = setTimeout(() => void refreshEvents(), 0);
    return () => clearTimeout(timer);
  }, [refreshEvents]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "task") void refreshTasks();
      if (event.entity === "event") void refreshEvents();
      if (event.entity === "reminder") void refreshReminders();
    },
    onReconnect: () => {
      void refreshTasks();
      void refreshEvents();
      void refreshReminders();
    },
  });

  function switchMode(next: Mode) {
    setMode(next);
    if (next === "month") {
      setCursor(selected);
    }
    // Keep the address shareable without a server round trip.
    window.history.replaceState(null, "", next === "month" ? "/plan?view=month" : "/plan");
  }

  async function complete(task: TaskSummaryDto) {
    setBusyId(task.id);
    setError(null);
    try {
      await apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: { version: task.version, status: "COMPLETED" },
      });
      setNotice(tTasks("actions.completed", { title: task.title }));
      await refreshTasks();
    } catch (err) {
      setError(taskError(err));
      if (errorCodeOf(err) === "CONFLICT") await refreshTasks();
    } finally {
      setBusyId(null);
    }
  }

  // What the chip lets through.
  const showTasks = chip !== "events";
  const showEvents = chip !== "tasks" && filters.status === "open" && !filters.query.trim();
  const showReminders = (chip === "all" || chip === "mine") && filters.status === "open";
  const visibleOccurrences = showEvents
    ? occurrences.filter(
        (o) =>
          chip !== "mine" ||
          o.participants.length === 0 ||
          o.participants.some((p) => p.userId === currentUserId),
      )
    : [];
  const visibleTasks = showTasks ? tasks.tasks.filter((task) => !hidden.has(task.id)) : [];
  const activeReminders = showReminders
    ? reminders.filter((r) => r.status === "ACTIVE" && !hidden.has(r.id))
    : [];

  const itemsOn = (day: string, options: { withOverdue: boolean; withSent: boolean }) => {
    const items: PlanItem[] = [
      ...onDay(visibleOccurrences, day).map((occurrence) => ({
        type: "event" as const,
        key: `e-${occurrence.eventId}-${occurrence.occurrenceDate}`,
        occurrence,
      })),
      ...visibleTasks
        .filter((task) => task.dueDate === day && (options.withOverdue || task.due !== "OVERDUE"))
        .map((task) => ({ type: "task" as const, key: `t-${task.id}`, task })),
      ...(showReminders ? reminders : [])
        .filter((r) => r.date === day && (options.withSent || r.status === "ACTIVE"))
        .map((reminder) => ({ type: "reminder" as const, key: `r-${reminder.id}`, reminder })),
    ];
    return sortDay(items);
  };

  const taskItems = (list: TaskSummaryDto[]): PlanItem[] =>
    list.map((task) => ({ type: "task" as const, key: `t-${task.id}`, task }));

  const filterCount = activeFilterCount(filters);
  // Closed tasks and search results are a plain list, not a schedule.
  const flat = filters.status !== "open" || filters.query.trim() !== "";

  function deleteWithUndo(item: PlanItem) {
    if (item.type === "event") return;
    const id = item.type === "task" ? item.task.id : item.reminder.id;
    const title = item.type === "task" ? item.task.title : item.reminder.title;
    const unhide = () =>
      setHidden((current) => new Set([...current].filter((value) => value !== id)));
    setHidden((current) => new Set([...current, id]));
    showToast({
      message: tPlanList("deleted", { title }),
      onUndo: unhide,
      onCommit: () => {
        const path = item.type === "task" ? `/tasks/${id}` : `/reminders/${id}`;
        void apiRequest(path, { method: "DELETE", keepalive: true })
          .catch(showError)
          .finally(() => {
            unhide();
            void (item.type === "task" ? refreshTasks() : refreshReminders());
          });
      },
    });
  }

  const rowProps = {
    today,
    busyId,
    onComplete: (task: TaskSummaryDto) => void complete(task),
    onReminder: setEditing,
    onDelete: deleteWithUndo,
  };

  let body: ReactNode;
  if (flat) {
    body =
      visibleTasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
      ) : (
        <Section title={t("found", { count: visibleTasks.length })}>
          <Rows items={taskItems(visibleTasks)} showDate {...rowProps} />
        </Section>
      );
  } else if (mode === "feed") {
    const lastDay = addDays(today, feedDays - 1);
    const overdue = visibleTasks.filter((task) => task.due === "OVERDUE");
    const days = Array.from({ length: feedDays }, (_, index) => addDays(today, index))
      .map((day) => ({ day, items: itemsOn(day, { withOverdue: false, withSent: false }) }))
      .filter(({ day, items }) => day === today || items.length > 0);
    const later = visibleTasks.filter(
      (task) => task.dueDate && task.dueDate > lastDay && task.due !== "OVERDUE",
    );
    const noDate = visibleTasks.filter((task) => !task.dueDate);
    const empty =
      overdue.length === 0 &&
      days.every(({ items }) => items.length === 0) &&
      later.length === 0 &&
      noDate.length === 0 &&
      activeReminders.length === 0;

    body = empty ? (
      filterCount > 0 || chip !== "all" ? (
        <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
      ) : (
        <EmptyState
          icon={CalendarCheck}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      )
    ) : (
      <>
        {overdue.length > 0 && (
          <Section title={t("overdue", { count: overdue.length })} tone="danger">
            <Rows items={taskItems(overdue)} showDate {...rowProps} />
          </Section>
        )}
        {days.map(({ day, items }) => (
          <Section
            key={day}
            title={dayHeading(day, today)}
            tone={day === today ? "today" : undefined}
          >
            {items.length === 0 ? (
              <p className="px-1 text-sm text-muted-foreground">{t("todayEmpty")}</p>
            ) : (
              <Rows items={items} showDate={false} {...rowProps} />
            )}
          </Section>
        ))}
        {feedDays === FEED_DAYS ? (
          <Button
            variant="outline"
            className="h-11 self-start px-4"
            onClick={() => setFeedDays(FEED_DAYS * 2)}
          >
            {t("showMore", { count: FEED_DAYS })}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t("moreInMonth")}</p>
        )}
        {later.length > 0 && (
          <Section title={t("later", { count: later.length })}>
            <Rows items={taskItems(later)} showDate {...rowProps} />
          </Section>
        )}
        {noDate.length > 0 && (
          <Section title={t("noDate", { count: noDate.length })}>
            <Rows items={taskItems(noDate)} showDate {...rowProps} />
          </Section>
        )}
      </>
    );
  } else {
    const selectedItems = itemsOn(selected, { withOverdue: true, withSent: true });
    const monthTitle = format.dateTime(new Date(`${cursor}T00:00:00Z`), {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    body = (
      <>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            className="size-11"
            aria-label={tCalendar("previous")}
            onClick={() => {
              const next = shiftMonth(cursor, -1);
              setCursor(next);
              setSelected(firstOfMonth(next));
            }}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <h2 className="min-w-0 flex-1 text-center text-base font-semibold first-letter:uppercase">
            {monthTitle}
          </h2>
          <Button
            variant="ghost"
            className="size-11"
            aria-label={tCalendar("next")}
            onClick={() => {
              const next = shiftMonth(cursor, 1);
              setCursor(next);
              setSelected(firstOfMonth(next));
            }}
          >
            <ChevronRight aria-hidden />
          </Button>
          <Button
            variant="outline"
            className="h-11 px-3"
            onClick={() => {
              setCursor(today);
              setSelected(today);
            }}
          >
            {tCalendar("today")}
          </Button>
        </div>
        <MonthGrid
          from={range.from}
          month={cursor.slice(0, 7)}
          today={today}
          selected={selected}
          itemsOn={(day) => itemsOn(day, { withOverdue: true, withSent: true })}
          onSelect={setSelected}
        />
        <Section
          title={dayHeading(selected, today)}
          tone={selected === today ? "today" : undefined}
        >
          {selectedItems.length === 0 ? (
            <p className="px-1 text-sm text-muted-foreground">{t("dayEmpty")}</p>
          ) : (
            <Rows items={selectedItems} showDate={false} {...rowProps} />
          )}
        </Section>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label={t("modesLabel")}
            className="inline-flex rounded-full bg-muted p-1"
          >
            {(["feed", "month"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => switchMode(value)}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  mode === value
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`modes.${value}`)}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            className={cn("ml-auto h-11 gap-1.5 px-3", filterCount > 0 && "text-primary")}
            onClick={() => setFiltersOpen(true)}
          >
            <SlidersHorizontal aria-hidden />
            {filterCount > 0 ? t("filtersActive", { count: filterCount }) : t("filters")}
          </Button>
        </div>
        <div
          role="group"
          aria-label={t("chipsLabel")}
          className="-mx-1 flex scrollbar-none gap-1.5 overflow-x-auto px-1"
        >
          {CHIPS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={chip === value}
              onClick={() => setChip(value)}
              className={cn(
                "inline-flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                chip === value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`chips.${value}`)}
            </button>
          ))}
        </div>
      </div>

      <ErrorText message={error} />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      {body}

      <FiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        members={members}
        filters={filters}
        onChange={setFilters}
      />

      {editing && (
        <ReminderSheet
          key={editing.id}
          reminder={editing}
          onClose={() => setEditing(null)}
          onChanged={() => void refreshReminders()}
        />
      )}
    </>
  );
}

function Section({
  title,
  tone,
  children,
}: {
  title: string;
  tone?: "danger" | "today";
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2
        className={cn(
          "px-1 text-sm font-semibold first-letter:uppercase",
          tone === "danger" && "text-destructive",
          tone === "today" && "text-primary",
          !tone && "text-muted-foreground",
        )}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Rows({
  items,
  showDate,
  today,
  busyId,
  onComplete,
  onReminder,
  onDelete,
}: {
  items: PlanItem[];
  showDate: boolean;
  today: string;
  busyId: string | null;
  onComplete: (task: TaskSummaryDto) => void;
  onReminder: (reminder: ReminderDto) => void;
  onDelete: (item: PlanItem) => void;
}) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {items.map((item) => (
        <PlanRow
          key={item.key}
          item={item}
          today={today}
          showDate={showDate}
          busy={item.type === "task" && busyId === item.task.id}
          onComplete={onComplete}
          onReminder={onReminder}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}

function FiltersSheet({
  open,
  onOpenChange,
  members,
  filters,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: MemberDto[];
  filters: TaskFilters;
  onChange: (filters: TaskFilters) => void;
}) {
  const t = useTranslations("Plan");
  const tTasks = useTranslations("Tasks");
  const tCommon = useTranslations("Common");
  const set = <K extends keyof TaskFilters>(key: K, value: TaskFilters[K]) =>
    onChange({ ...filters, [key]: value });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("filtersTitle")}
      closeLabel={tCommon("close")}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="plan-search">{tTasks("searchLabel")}</Label>
        <Input
          id="plan-search"
          type="search"
          value={filters.query}
          placeholder={tTasks("searchPlaceholder")}
          onChange={(event) => set("query", event.target.value)}
          className="h-11 text-base md:text-sm"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="plan-status">{tTasks("statusFilter.label")}</Label>
          <select
            id="plan-status"
            value={filters.status}
            onChange={(event) => set("status", event.target.value as TaskStatusFilter)}
            className={selectClass}
          >
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {tTasks(`statusFilter.${status}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="plan-priority">{tTasks("priorityFilter.label")}</Label>
          <select
            id="plan-priority"
            value={filters.priority}
            onChange={(event) => set("priority", event.target.value as TaskPriority | "")}
            className={selectClass}
          >
            <option value="">{tTasks("priorityFilter.any")}</option>
            {TASK_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {tTasks(`priority.${priority}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="plan-assignee">{tTasks("assigneeFilter.label")}</Label>
          <select
            id="plan-assignee"
            value={filters.assigneeId}
            onChange={(event) => set("assigneeId", event.target.value)}
            className={selectClass}
          >
            <option value="">{tTasks("assigneeFilter.any")}</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {memberName(member)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={filters.privateOnly}
          onChange={(event) => set("privateOnly", event.target.checked)}
          className="size-5 accent-primary"
        />
        {t("privateOnly")}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 flex-1 px-5" onClick={() => onOpenChange(false)}>
          {t("applyFilters")}
        </Button>
        <Button variant="outline" className="h-11 px-4" onClick={() => onChange(NO_FILTERS)}>
          {t("resetFilters")}
        </Button>
      </div>
    </Sheet>
  );
}

// Edit or delete a personal reminder.
function ReminderSheet({
  reminder,
  onClose,
  onChanged,
}: {
  reminder: ReminderDto;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("Reminders");
  const tCommon = useTranslations("Common");
  const errorMessage = useReminderError();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <Sheet
        open={!confirming}
        onOpenChange={(open) => !open && onClose()}
        title={t("editTitle")}
        closeLabel={tCommon("close")}
      >
        <ReminderForm
          initial={{ title: reminder.title, date: reminder.date, time: reminder.time }}
          submitLabel={t("save")}
          onSubmit={async (draft) => {
            try {
              await apiRequest(`/reminders/${reminder.id}`, {
                method: "PATCH",
                body: { ...draft, version: reminder.version },
              });
            } catch (err) {
              throw new Error(errorMessage(err));
            }
            onChanged();
            onClose();
            return true;
          }}
        />
        <ErrorText message={error} />
        <Button
          variant="ghost"
          className="h-11 self-start px-3 text-destructive"
          onClick={() => setConfirming(true)}
        >
          {t("delete", { title: reminder.title })}
        </Button>
      </Sheet>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title={t("deleteConfirm", { title: reminder.title })}
        description={t("deleteText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          setPending(true);
          try {
            await apiRequest(`/reminders/${reminder.id}`, { method: "DELETE" });
            onChanged();
            onClose();
          } catch (err) {
            setError(errorMessage(err));
            setConfirming(false);
          } finally {
            setPending(false);
          }
        }}
      />
    </>
  );
}
