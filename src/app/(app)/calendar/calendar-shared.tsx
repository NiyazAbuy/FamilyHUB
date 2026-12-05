"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import {
  ALL_DAY_REMINDER_OFFSETS,
  EDIT_SCOPES,
  EVENT_DESCRIPTION_MAX,
  EVENT_TITLE_MAX,
  TIMED_REMINDER_OFFSETS,
  type EditScope,
  type EventKind,
} from "@/lib/calendar";
import type { TaskVisibility } from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type { EventDetailDto, OccurrenceDto } from "@/server/services/events.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";
import {
  memberName,
  RecurrenceFields,
  ruleFromFields,
  textareaClass,
  type RecurrenceFieldValues,
} from "../tasks/tasks-shared";

const CALENDAR_REASONS = [
  "END_BEFORE_START",
  "START_TIME_REQUIRED",
  "PARTICIPANTS_NOT_ALLOWED",
  "PARTICIPANT_NOT_MEMBER",
  "REMINDER_OFFSET_INVALID",
  "OCCURRENCE_REQUIRED",
  "ONLY_CREATOR_CAN_MAKE_PRIVATE",
] as const;
type CalendarReason = (typeof CALENDAR_REASONS)[number];

export function useCalendarErrorMessage() {
  const t = useTranslations("Calendar.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    const reason = errorReasonOf(error);
    if (reason && (CALENDAR_REASONS as readonly string[]).includes(reason)) {
      return t(reason as CalendarReason);
    }
    const code = errorCodeOf(error);
    if (code === "CONFLICT") return tShopping("conflict");
    return tErrors(code);
  };
}

export function eventHref(occurrence: { eventId: string; occurrenceDate: string }) {
  return `/calendar/events/${occurrence.eventId}?date=${occurrence.occurrenceDate}`;
}

// "Весь день", "18:00–19:30", or with dates for multi-day occurrences.
export function useOccurrenceTime() {
  const t = useTranslations("Calendar");
  const format = useFormatter();
  const day = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00Z`), {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return (
    occurrence: Pick<OccurrenceDto, "allDay" | "startDate" | "endDate" | "startTime" | "endTime">,
  ) => {
    const multiDay = occurrence.startDate !== occurrence.endDate;
    if (occurrence.allDay) {
      return multiDay
        ? t("timeRange", { start: day(occurrence.startDate), end: day(occurrence.endDate) })
        : t("allDay");
    }
    const start = occurrence.startTime ?? "";
    const end = occurrence.endTime ?? "";
    if (multiDay) {
      return t("timeRange", {
        start: `${day(occurrence.startDate)} ${start}`,
        end: `${day(occurrence.endDate)} ${end}`,
      });
    }
    return start === end ? start : t("timeRange", { start, end });
  };
}

export function useOffsetLabel() {
  const t = useTranslations("Calendar");
  return (offset: number, allDay: boolean) =>
    allDay
      ? t(`offsetsAllDay.at${offset as (typeof ALL_DAY_REMINDER_OFFSETS)[number]}`)
      : t(`offsets.at${offset as (typeof TIMED_REMINDER_OFFSETS)[number]}`);
}

// Asks which occurrences of a recurring series an edit or deletion applies to.
export function ScopeDialog({
  open,
  mode,
  onOpenChange,
  onChoose,
}: {
  open: boolean;
  mode: "edit" | "delete";
  onOpenChange: (open: boolean) => void;
  onChoose: (scope: EditScope) => void;
}) {
  const t = useTranslations("Calendar.scope");
  const tCommon = useTranslations("Common");
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={mode === "edit" ? t("editTitle") : t("deleteTitle")}
      description={t("description")}
      closeLabel={tCommon("close")}
    >
      <div className="flex flex-col gap-2">
        {EDIT_SCOPES.map((scope) => (
          <Button
            key={scope}
            variant={scope === "THIS_OCCURRENCE" ? "default" : "outline"}
            className="h-11 justify-start px-4"
            onClick={() => onChoose(scope)}
          >
            {t(scope)}
          </Button>
        ))}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- form

type FormState = RecurrenceFieldValues & {
  kind: EventKind;
  title: string;
  description: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  visibility: TaskVisibility;
  participantIds: string[];
  reminders: number[];
  showAge: boolean;
};

function addHour(time: string) {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return `${String(Math.min(hours + 1, 23)).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export type EventDefaults = { title?: string; startTime?: string };

// Week before and the morning of the day (ALL_DAY_REMINDER_OFFSETS).
const BIRTHDAY_DEFAULT_REMINDERS = [10080, 0];

function initialState(
  event: EventDetailDto | undefined,
  defaultDate: string,
  defaults: EventDefaults = {},
): FormState {
  if (!event) {
    return {
      kind: "EVENT",
      title: defaults.title ?? "",
      description: "",
      allDay: false,
      startDate: defaultDate,
      startTime: defaults.startTime ?? "",
      endDate: "",
      endTime: "",
      visibility: "FAMILY",
      participantIds: [],
      reminders: [],
      showAge: true,
      freq: "",
      interval: "1",
      byDay: [],
    };
  }
  const birthday = event.kind === "BIRTHDAY";
  return {
    kind: event.kind,
    title: event.title,
    description: event.description ?? "",
    allDay: event.allDay,
    // A birthday is edited as its series: the date of birth.
    startDate: birthday ? event.seriesStartDate : event.startDate,
    startTime: event.startTime ?? "",
    endDate: event.endDate === event.startDate ? "" : event.endDate,
    endTime: event.endTime ?? "",
    visibility: event.visibility,
    participantIds: event.participants.map((p) => p.userId),
    reminders: event.reminders,
    showAge: event.showAge,
    freq: event.recurrence?.freq ?? "",
    interval: String(event.recurrence?.interval ?? 1),
    byDay: event.recurrence?.byDay ?? [],
  };
}

export function EventFormSheet({
  open,
  onOpenChange,
  familyId,
  members,
  currentUserId,
  event,
  defaultDate,
  defaults,
  onDone,
  onConflict,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  members: MemberDto[];
  currentUserId: string;
  event?: EventDetailDto;
  defaultDate: string;
  // Prefilled values for a new event (from the quick-add sheet).
  defaults?: EventDefaults;
  onDone: (result: { id: string; occurrenceDate: string; title: string }) => void;
  onConflict?: () => void;
}) {
  const t = useTranslations("Calendar");
  const tTasks = useTranslations("Tasks");
  const tCommon = useTranslations("Common");
  const errorMessage = useCalendarErrorMessage();
  const offsetLabel = useOffsetLabel();
  const ids = useId();
  const [state, setState] = useState(() => initialState(event, defaultDate, defaults));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setState((current) => ({ ...current, [key]: value }));
  const birthday = state.kind === "BIRTHDAY";
  const allDay = birthday || state.allDay;
  const isPrivate = state.visibility === "PRIVATE";
  const offsets: readonly number[] = allDay ? ALL_DAY_REMINDER_OFFSETS : TIMED_REMINDER_OFFSETS;
  const canMakePrivate =
    !event || event.createdBy === currentUserId || event.visibility === "PRIVATE";
  // Birthdays and single events are edited as a whole.
  const needsScope = Boolean(event?.recurring) && !birthday && event?.kind !== "BIRTHDAY";

  function payload() {
    return {
      title: state.title.trim(),
      description: state.description.trim() || null,
      kind: state.kind,
      visibility: state.visibility,
      allDay,
      startDate: state.startDate,
      startTime: allDay ? null : state.startTime || null,
      endDate: birthday ? null : state.endDate || null,
      endTime: allDay ? null : state.endTime || null,
      participantIds: isPrivate ? [] : state.participantIds,
      recurrence: birthday ? null : ruleFromFields(state, state.startDate),
      reminders: state.reminders.filter((offset) => offsets.includes(offset)),
      showAge: birthday && state.showAge,
    };
  }

  function validate(): boolean {
    if (!state.title.trim()) {
      setError(t("form.titleRequired"));
      return false;
    }
    if (!allDay && !state.startTime) {
      setError(t("form.startTimeRequired"));
      return false;
    }
    return true;
  }

  async function save(scope: EditScope) {
    setPending(true);
    setError(null);
    try {
      const body = payload();
      if (!event) {
        const created = await apiRequest<{ id: string; occurrenceDate: string }>(
          `/families/${familyId}/calendar-events`,
          { method: "POST", body },
        );
        setState(initialState(undefined, defaultDate));
        onDone({ ...created, title: body.title });
        return;
      }
      const occurrenceDate =
        event.kind === "BIRTHDAY" ? event.seriesStartDate : event.occurrenceDate;
      const result = await apiRequest<{ id: string; occurrenceDate: string }>(
        `/events/${event.eventId}`,
        {
          method: "PATCH",
          body: { ...body, version: event.version, scope, occurrenceDate },
        },
      );
      onDone({ ...result, title: body.title });
    } catch (err) {
      setError(errorMessage(err));
      if (errorCodeOf(err) === "CONFLICT") onConflict?.();
    } finally {
      setPending(false);
    }
  }

  function submit(formEvent: FormEvent) {
    formEvent.preventDefault();
    if (!validate()) return;
    if (needsScope) setScopeOpen(true);
    else void save("ALL");
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={event ? t("form.editTitle") : t("form.createTitle")}
      closeLabel={tCommon("close")}
    >
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {!event && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-kind`}>{t("form.kindLabel")}</Label>
            <select
              id={`${ids}-kind`}
              value={state.kind}
              onChange={(e) => {
                const kind = e.target.value as EventKind;
                set("kind", kind);
                // A new birthday reminds the family a week ahead and on the day;
                // the boxes below can change that.
                if (kind === "BIRTHDAY" && state.reminders.length === 0) {
                  set("reminders", [...BIRTHDAY_DEFAULT_REMINDERS]);
                }
              }}
              className={selectClass}
            >
              <option value="EVENT">{t("kinds.EVENT")}</option>
              <option value="BIRTHDAY">{t("kinds.BIRTHDAY")}</option>
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-title`}>
            {birthday ? t("form.birthdayNameLabel") : t("form.titleLabel")}
          </Label>
          <Input
            id={`${ids}-title`}
            value={state.title}
            maxLength={EVENT_TITLE_MAX}
            placeholder={birthday ? t("form.birthdayPlaceholder") : t("form.titlePlaceholder")}
            onChange={(e) => set("title", e.target.value)}
            className="h-11 text-base md:text-sm"
          />
        </div>

        {birthday ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-start-date`}>{t("form.birthdayDateLabel")}</Label>
              <Input
                id={`${ids}-start-date`}
                type="date"
                value={state.startDate}
                onChange={(e) => set("startDate", e.target.value)}
                className="h-11 text-base md:text-sm"
              />
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/50">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={state.showAge}
                onChange={(e) => set("showAge", e.target.checked)}
              />
              <span className="text-sm">{t("form.showAgeLabel")}</span>
            </label>
          </div>
        ) : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/50">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={state.allDay}
                onChange={(e) => set("allDay", e.target.checked)}
              />
              <span className="text-sm font-medium">{t("form.allDayLabel")}</span>
            </label>
            {/* Date | time pairs; without times the two dates share the row
                equally, or stack on narrow phones. */}
            <div
              className={cn(
                // Fields line up at the bottom when one label wraps.
                "grid gap-3 [&>div]:justify-end",
                state.allDay
                  ? "grid-cols-1 min-[400px]:grid-cols-2"
                  : "grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)]",
              )}
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-start-date`}>{t("form.startDateLabel")}</Label>
                <Input
                  id={`${ids}-start-date`}
                  type="date"
                  value={state.startDate}
                  onChange={(e) => set("startDate", e.target.value)}
                  className="h-11 text-base md:text-sm"
                />
              </div>
              {!state.allDay && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-start-time`}>{t("form.startTimeLabel")}</Label>
                  <Input
                    id={`${ids}-start-time`}
                    type="time"
                    value={state.startTime}
                    onChange={(e) => {
                      const value = e.target.value;
                      setState((current) => ({
                        ...current,
                        startTime: value,
                        endTime: current.endTime || !value ? current.endTime : addHour(value),
                      }));
                    }}
                    className="h-11 text-base md:text-sm"
                  />
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-end-date`}>
                  {/* One inline run, so «(необязательно)» wraps as text instead
                      of becoming a separate flex item of the label. */}
                  <span>
                    {t("form.endDateLabel")}{" "}
                    <span className="font-normal text-muted-foreground">
                      ({tCommon("optional")})
                    </span>
                  </span>
                </Label>
                <Input
                  id={`${ids}-end-date`}
                  type="date"
                  value={state.endDate}
                  min={state.startDate}
                  onChange={(e) => set("endDate", e.target.value)}
                  className="h-11 text-base md:text-sm"
                />
              </div>
              {!state.allDay && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-end-time`}>{t("form.endTimeLabel")}</Label>
                  <Input
                    id={`${ids}-end-time`}
                    type="time"
                    value={state.endTime}
                    onChange={(e) => set("endTime", e.target.value)}
                    className="h-11 text-base md:text-sm"
                  />
                </div>
              )}
            </div>
            <RecurrenceFields
              id={`${ids}-freq`}
              label={t("form.recurrenceLabel")}
              anchorDate={state.startDate}
              value={state}
              onChange={(patch) => setState((current) => ({ ...current, ...patch }))}
            />
          </>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">{t("form.remindersLabel")}</legend>
          {offsets.map((offset) => (
            <label
              key={offset}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/50"
            >
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={state.reminders.includes(offset)}
                onChange={(e) =>
                  set(
                    "reminders",
                    e.target.checked
                      ? [...state.reminders, offset]
                      : state.reminders.filter((value) => value !== offset),
                  )
                }
              />
              <span className="text-sm">{offsetLabel(offset, allDay)}</span>
            </label>
          ))}
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-visibility`}>{t("form.visibilityLabel")}</Label>
          <select
            id={`${ids}-visibility`}
            value={state.visibility}
            onChange={(e) => set("visibility", e.target.value as TaskVisibility)}
            className={selectClass}
          >
            <option value="FAMILY">{t("form.visibility.FAMILY")}</option>
            <option value="PRIVATE" disabled={!canMakePrivate}>
              {t("form.visibility.PRIVATE")}
            </option>
          </select>
          {isPrivate && <p className="text-xs text-muted-foreground">{t("form.privateHint")}</p>}
        </div>

        {!isPrivate && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium">{t("form.participantsLabel")}</legend>
            {members.map((member) => (
              <label
                key={member.userId}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted/50"
              >
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={state.participantIds.includes(member.userId)}
                  onChange={(e) =>
                    set(
                      "participantIds",
                      e.target.checked
                        ? [...state.participantIds, member.userId]
                        : state.participantIds.filter((id) => id !== member.userId),
                    )
                  }
                />
                <span className="min-w-0 break-words">
                  {member.userId === currentUserId
                    ? tTasks("form.me", { name: memberName(member) })
                    : memberName(member)}
                </span>
              </label>
            ))}
            <p className="px-2 text-xs text-muted-foreground">{t("form.participantsHint")}</p>
          </fieldset>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-description`}>
            {t("form.descriptionLabel")}{" "}
            <span className="font-normal text-muted-foreground">({tCommon("optional")})</span>
          </Label>
          <textarea
            id={`${ids}-description`}
            value={state.description}
            maxLength={EVENT_DESCRIPTION_MAX}
            onChange={(e) => set("description", e.target.value)}
            className={textareaClass}
          />
        </div>

        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending}>
          {pending ? tCommon("saving") : event ? t("form.submitEdit") : t("form.submitCreate")}
        </Button>
      </form>

      <ScopeDialog
        open={scopeOpen}
        mode="edit"
        onOpenChange={setScopeOpen}
        onChoose={(scope) => {
          setScopeOpen(false);
          void save(scope);
        }}
      />
    </Sheet>
  );
}
