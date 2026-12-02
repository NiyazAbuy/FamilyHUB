"use client";

import { AlertTriangle, CalendarClock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";

import { cn } from "cn";

import { displayName } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf, newIdempotencyKey } from "@/lib/api/client";
import { addDays } from "@/lib/inventory";
import {
  RECURRENCE_FREQUENCIES,
  RECURRENCE_INTERVAL_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_PRIORITIES,
  TASK_TITLE_MAX,
  WEEKDAYS,
  weekdayOf,
  type DueState,
  type RecurrenceFrequency,
  type RecurrenceRule,
  type TaskPriority,
  type TaskVisibility,
  type Weekday,
} from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type { TaskDetailDto } from "@/server/services/tasks.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";

export const textareaClass =
  "min-h-24 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm";

const TASK_REASONS = [
  "ASSIGNEES_NOT_ALLOWED",
  "ASSIGNEE_NOT_MEMBER",
  "ONLY_CREATOR_CAN_MAKE_PRIVATE",
  "RECURRENCE_NEEDS_DUE_DATE",
  "CHECKLIST_LIMIT",
] as const;
type TaskReason = (typeof TASK_REASONS)[number];

export function useTaskErrorMessage() {
  const t = useTranslations("Tasks.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    const reason = errorReasonOf(error);
    if (reason && (TASK_REASONS as readonly string[]).includes(reason)) {
      return t(reason as TaskReason);
    }
    const code = errorCodeOf(error);
    if (code === "CONFLICT") return tShopping("conflict");
    return tErrors(code);
  };
}

// "Сегодня, 18:00", "Завтра", "5 декабря" or "Просрочено: 3 декабря".
export function useDueLabel() {
  const t = useTranslations("Tasks.due");
  const format = useFormatter();
  return (
    task: { dueDate: string | null; dueTime: string | null; due: DueState },
    today: string,
  ) => {
    if (!task.dueDate) return null;
    const date = format.dateTime(new Date(`${task.dueDate}T00:00:00Z`), {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
    const time = task.dueTime;
    if (task.due === "OVERDUE") return t("overdue", { date: time ? `${date}, ${time}` : date });
    if (task.dueDate === today) return time ? t("todayAt", { time }) : t("today");
    if (task.dueDate === addDays(today, 1)) return time ? t("tomorrowAt", { time }) : t("tomorrow");
    return time ? t("dateAt", { date, time }) : t("date", { date });
  };
}

export function DueBadge({
  task,
  today,
  className,
}: {
  task: { dueDate: string | null; dueTime: string | null; due: DueState };
  today: string;
  className?: string;
}) {
  const label = useDueLabel()(task, today);
  if (!label) return null;
  const overdue = task.due === "OVERDUE";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        overdue
          ? "bg-destructive/10 text-destructive"
          : task.due === "TODAY"
            ? "bg-primary/10 text-primary"
            : "bg-muted text-muted-foreground",
        className,
      )}
    >
      {overdue ? (
        <AlertTriangle aria-hidden className="size-3" />
      ) : (
        <CalendarClock aria-hidden className="size-3" />
      )}
      {label}
    </span>
  );
}

// Only noticeable priorities are badged; "Обычный" stays quiet.
export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const t = useTranslations("Tasks.priority");
  if (priority !== "HIGH" && priority !== "URGENT") return null;
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-medium",
        priority === "URGENT"
          ? "bg-destructive/10 text-destructive"
          : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
      )}
    >
      {t(priority)}
    </span>
  );
}

export function useRecurrenceSummary() {
  const t = useTranslations("Tasks.recurrence");
  return (rule: RecurrenceRule) => {
    const base =
      rule.interval === 1 ? t(rule.freq) : t(`every.${rule.freq}`, { count: rule.interval });
    if (rule.freq !== "WEEKLY" || !rule.byDay || rule.byDay.length === 0) return base;
    const days = WEEKDAYS.filter((day) => rule.byDay?.includes(day))
      .map((day) => t(`weekdays.${day}`))
      .join(", ");
    return t("withDays", { rule: base, days });
  };
}

export function memberName(member: Pick<MemberDto, "firstName" | "lastName" | "username">) {
  return displayName(member);
}

// ---------------------------------------------------------------- form

type FormState = {
  title: string;
  description: string;
  dueDate: string;
  dueTime: string;
  priority: TaskPriority;
  visibility: TaskVisibility;
  assigneeIds: string[];
  freq: RecurrenceFrequency | "";
  interval: string;
  byDay: Weekday[];
  remind: boolean;
};

export type TaskDefaults = { title?: string; dueDate?: string; dueTime?: string };

function initialState(
  task: TaskDetailDto | undefined,
  currentUserId: string,
  defaults: TaskDefaults = {},
): FormState {
  if (!task) {
    return {
      title: defaults.title ?? "",
      description: "",
      dueDate: defaults.dueDate ?? "",
      dueTime: defaults.dueTime ?? "",
      priority: "MEDIUM",
      visibility: "FAMILY",
      assigneeIds: [currentUserId],
      freq: "",
      interval: "1",
      byDay: [],
      remind: true,
    };
  }
  return {
    title: task.title,
    description: task.description ?? "",
    dueDate: task.dueDate ?? "",
    dueTime: task.dueTime ?? "",
    priority: task.priority,
    visibility: task.visibility,
    assigneeIds: task.assignees.map((a) => a.userId),
    freq: task.recurrence?.freq ?? "",
    interval: String(task.recurrence?.interval ?? 1),
    byDay: task.recurrence?.byDay ?? [],
    remind: task.remind,
  };
}

export function ruleFromFields(
  fields: { freq: RecurrenceFrequency | ""; interval: string; byDay: Weekday[] },
  anchorDate: string,
): RecurrenceRule | null {
  if (!fields.freq || !anchorDate) return null;
  const interval = Math.min(Math.max(Number(fields.interval) || 1, 1), RECURRENCE_INTERVAL_MAX);
  const rule: RecurrenceRule = { freq: fields.freq, interval };
  if (fields.freq === "WEEKLY") {
    rule.byDay = fields.byDay.length > 0 ? fields.byDay : [weekdayOf(anchorDate)];
  }
  return rule;
}

export type RecurrenceFieldValues = {
  freq: RecurrenceFrequency | "";
  interval: string;
  byDay: Weekday[];
};

// Frequency, interval and weekdays; shared by the task and event forms.
export function RecurrenceFields({
  id,
  label,
  anchorDate,
  needsDateHint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  anchorDate: string;
  needsDateHint?: string;
  value: RecurrenceFieldValues;
  onChange: (patch: Partial<RecurrenceFieldValues>) => void;
}) {
  const t = useTranslations("Tasks");
  const enabled = Boolean(anchorDate);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <select
          id={id}
          value={value.freq}
          disabled={!enabled}
          onChange={(event) => onChange({ freq: event.target.value as RecurrenceFrequency | "" })}
          className={selectClass}
          aria-describedby={!enabled && needsDateHint ? `${id}-hint` : undefined}
        >
          <option value="">{t("recurrence.none")}</option>
          {RECURRENCE_FREQUENCIES.map((freq) => (
            <option key={freq} value={freq}>
              {t(`recurrence.${freq}`)}
            </option>
          ))}
        </select>
        {value.freq && enabled && (
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={RECURRENCE_INTERVAL_MAX}
            aria-label={t("form.intervalLabel")}
            value={value.interval}
            onChange={(event) => onChange({ interval: event.target.value })}
            className="h-11 w-20 shrink-0 text-base md:text-sm"
          />
        )}
      </div>
      {!enabled && needsDateHint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {needsDateHint}
        </p>
      )}
      {value.freq === "WEEKLY" && enabled && (
        <fieldset className="mt-1 flex flex-col gap-1.5">
          <legend className="mb-1 text-sm text-muted-foreground">{t("form.daysLabel")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const current = value.byDay.length > 0 ? value.byDay : [weekdayOf(anchorDate)];
              const selected = current.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    const next = selected ? current.filter((d) => d !== day) : [...current, day];
                    if (next.length > 0) onChange({ byDay: next });
                  }}
                  className={cn(
                    "size-11 rounded-full text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(`recurrence.weekdays.${day}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}

function ruleOf(state: FormState): RecurrenceRule | null {
  return ruleFromFields(state, state.dueDate);
}

function sameRule(a: RecurrenceRule | null, b: RecurrenceRule | null) {
  if (!a || !b) return a === b;
  return (
    a.freq === b.freq &&
    a.interval === b.interval &&
    (a.byDay ?? []).join() === (b.byDay ?? []).join()
  );
}

// Create or edit a task. Input is kept when a request fails.
export function TaskFormSheet({
  open,
  onOpenChange,
  familyId,
  members,
  currentUserId,
  task,
  defaults,
  onDone,
  onConflict,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  members: MemberDto[];
  currentUserId: string;
  task?: TaskDetailDto;
  // Prefilled values for a new task (from the quick-add sheet).
  defaults?: TaskDefaults;
  onDone: (result: { id: string; title: string }) => void;
  onConflict?: () => void;
}) {
  const t = useTranslations("Tasks");
  const tCommon = useTranslations("Common");
  const errorMessage = useTaskErrorMessage();
  const ids = useId();
  const [state, setState] = useState(() => initialState(task, currentUserId, defaults));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKey = useRef<string | null>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setState((current) => ({ ...current, [key]: value }));
  const isPrivate = state.visibility === "PRIVATE";
  const canMakePrivate = !task || task.creatorId === currentUserId || task.visibility === "PRIVATE";

  // Members who left the family but are still assigned stay visible.
  const people = [
    ...members.map((m) => ({
      userId: m.userId,
      label: m.userId === currentUserId ? t("form.me", { name: memberName(m) }) : memberName(m),
    })),
    ...(task?.assignees ?? [])
      .filter((a) => !members.some((m) => m.userId === a.userId))
      .map((a) => ({ userId: a.userId, label: t("assigneesSheet.leftFamily", { name: a.name }) })),
  ];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const title = state.title.trim();
    if (!title) {
      setError(t("form.titleRequired"));
      return;
    }
    const assigneeIds = isPrivate ? [] : state.assigneeIds;
    const fields = {
      title,
      description: state.description.trim() || null,
      priority: state.priority,
      visibility: state.visibility,
      dueDate: state.dueDate || null,
      dueTime: state.dueDate && state.dueTime ? state.dueTime : null,
      remind: state.remind,
    };
    const rule = ruleOf(state);

    setPending(true);
    setError(null);
    try {
      if (!task) {
        createKey.current ??= newIdempotencyKey();
        const created = await apiRequest<{ id: string }>(`/families/${familyId}/tasks`, {
          method: "POST",
          body: { ...fields, assigneeIds, recurrence: rule },
          idempotencyKey: createKey.current,
        });
        createKey.current = null;
        setState(initialState(undefined, currentUserId));
        onDone({ id: created.id, title });
        return;
      }
      const assigneesChanged =
        [...assigneeIds].sort().join() !==
        task.assignees
          .map((a) => a.userId)
          .sort()
          .join();
      const putAssignees = () =>
        apiRequest(`/tasks/${task.id}/assignees`, {
          method: "PUT",
          body: { userIds: assigneeIds },
        });
      // A task becomes private only without other assignees, so remove them first.
      if (assigneesChanged && isPrivate) await putAssignees();
      await apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: { version: task.version, ...fields },
      });
      if (assigneesChanged && !isPrivate) await putAssignees();
      if (!sameRule(rule, task.recurrence)) {
        await apiRequest(`/tasks/${task.id}/recurrence`, {
          method: "PUT",
          body: { recurrence: rule },
        });
      }
      onDone({ id: task.id, title });
    } catch (err) {
      setError(errorMessage(err));
      if (errorCodeOf(err) === "CONFLICT") onConflict?.();
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={task ? t("form.editTitle") : t("form.createTitle")}
      closeLabel={tCommon("close")}
    >
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-title`}>{t("form.titleLabel")}</Label>
          <Input
            id={`${ids}-title`}
            value={state.title}
            maxLength={TASK_TITLE_MAX}
            placeholder={t("form.titlePlaceholder")}
            onChange={(event) => set("title", event.target.value)}
            className="h-11 text-base md:text-sm"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-description`}>
            {t("form.descriptionLabel")}{" "}
            <span className="font-normal text-muted-foreground">({tCommon("optional")})</span>
          </Label>
          <textarea
            id={`${ids}-description`}
            value={state.description}
            maxLength={TASK_DESCRIPTION_MAX}
            onChange={(event) => set("description", event.target.value)}
            className={textareaClass}
          />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,8rem)] gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-date`}>{t("form.dueDateLabel")}</Label>
            <Input
              id={`${ids}-date`}
              type="date"
              value={state.dueDate}
              onChange={(event) => set("dueDate", event.target.value)}
              className="h-11 text-base md:text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-time`}>{t("form.dueTimeLabel")}</Label>
            <Input
              id={`${ids}-time`}
              type="time"
              value={state.dueTime}
              disabled={!state.dueDate}
              onChange={(event) => set("dueTime", event.target.value)}
              className="h-11 text-base md:text-sm"
              aria-describedby={`${ids}-time-hint`}
            />
          </div>
          <p id={`${ids}-time-hint`} className="col-span-2 -mt-1 text-xs text-muted-foreground">
            {t("form.dueTimeHint")}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-priority`}>{t("form.priorityLabel")}</Label>
            <select
              id={`${ids}-priority`}
              value={state.priority}
              onChange={(event) => set("priority", event.target.value as TaskPriority)}
              className={selectClass}
            >
              {TASK_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {t(`priority.${priority}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-visibility`}>{t("form.visibilityLabel")}</Label>
            <select
              id={`${ids}-visibility`}
              value={state.visibility}
              onChange={(event) => set("visibility", event.target.value as TaskVisibility)}
              className={selectClass}
              aria-describedby={isPrivate ? `${ids}-private-hint` : undefined}
            >
              <option value="FAMILY">{t("form.visibility.FAMILY")}</option>
              <option value="PRIVATE" disabled={!canMakePrivate}>
                {t("form.visibility.PRIVATE")}
              </option>
            </select>
          </div>
          {isPrivate && (
            <p id={`${ids}-private-hint`} className="text-xs text-muted-foreground sm:col-span-2">
              {t("form.privateHint")}
            </p>
          )}
        </div>

        {!isPrivate && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium">{t("form.assigneesLabel")}</legend>
            {people.map((person) => (
              <label
                key={person.userId}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/50"
              >
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={state.assigneeIds.includes(person.userId)}
                  onChange={(event) =>
                    set(
                      "assigneeIds",
                      event.target.checked
                        ? [...state.assigneeIds, person.userId]
                        : state.assigneeIds.filter((id) => id !== person.userId),
                    )
                  }
                />
                <span className="min-w-0 break-words">{person.label}</span>
              </label>
            ))}
          </fieldset>
        )}

        <RecurrenceFields
          id={`${ids}-freq`}
          label={t("form.recurrenceLabel")}
          anchorDate={state.dueDate}
          needsDateHint={t("form.recurrenceNeedsDate")}
          value={state}
          onChange={(patch) => setState((current) => ({ ...current, ...patch }))}
        />

        {state.dueDate && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-primary"
              checked={state.remind}
              onChange={(event) => set("remind", event.target.checked)}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{t("form.remindLabel")}</span>
              <span className="text-xs text-muted-foreground">{t("form.remindHint")}</span>
            </span>
          </label>
        )}

        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending}>
          {pending ? tCommon("saving") : task ? t("form.submitEdit") : t("form.submitCreate")}
        </Button>
      </form>
    </Sheet>
  );
}
