"use client";

import { Cake, ChevronLeft, ChevronRight, Lock, Plus, Repeat } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api/client";
import { addDays } from "@/lib/inventory";
import {
  AGENDA_DAYS,
  CALENDAR_MODES as MODES,
  firstOfMonth,
  rangeFor,
  shiftMonth,
  type CalendarMode,
} from "@/lib/calendar";
import { WEEKDAYS } from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type { OccurrenceDto } from "@/server/services/events.service";

import { ErrorText } from "../shopping/shopping-shared";

import {
  EventFormSheet,
  eventHref,
  useCalendarErrorMessage,
  useOccurrenceTime,
} from "./calendar-shared";

function onDay(occurrences: OccurrenceDto[], day: string) {
  return occurrences.filter((o) => o.startDate <= day && o.endDate >= day);
}

export function CalendarView({
  familyId,
  currentUserId,
  members,
  initialToday,
  initialOccurrences,
}: {
  familyId: string;
  currentUserId: string;
  members: MemberDto[];
  initialToday: string;
  initialOccurrences: OccurrenceDto[];
}) {
  const t = useTranslations("Calendar");
  const format = useFormatter();
  const errorMessage = useCalendarErrorMessage();
  const router = useRouter();

  const [mode, setMode] = useState<CalendarMode>("month");
  const [today, setToday] = useState(initialToday);
  const [cursor, setCursor] = useState(initialToday);
  const [selected, setSelected] = useState(initialToday);
  const [occurrences, setOccurrences] = useState(initialOccurrences);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const range = rangeFor(mode, cursor);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<{ today: string; occurrences: OccurrenceDto[] }>(
        `/families/${familyId}/calendar-events?from=${range.from}&to=${range.to}`,
      );
      setOccurrences(data.occurrences);
      setToday(data.today);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [familyId, range.from, range.to, errorMessage]);

  // Load the visible range whenever it changes (navigation, view switch).
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the range changes
  }, [range.from, range.to]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "event") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  function move(direction: 1 | -1) {
    const next =
      mode === "month"
        ? shiftMonth(cursor, direction)
        : addDays(cursor, direction * (mode === "week" ? 7 : AGENDA_DAYS));
    setCursor(next);
    setSelected(mode === "month" ? firstOfMonth(next) : next);
  }

  const dayLabel = (
    iso: string,
    options: Pick<Intl.DateTimeFormatOptions, "day" | "month" | "year">,
  ) => format.dateTime(new Date(`${iso}T00:00:00Z`), { ...options, timeZone: "UTC" });

  const heading =
    mode === "month"
      ? dayLabel(cursor, { month: "long", year: "numeric" })
      : `${dayLabel(range.from, { day: "numeric", month: "short" })} – ${dayLabel(range.to, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}`;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t("viewsLabel")} className="flex gap-1">
          {MODES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                setCursor(selected);
              }}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                mode === value
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`views.${value}`)}
            </button>
          ))}
        </div>
        <Button
          className="h-11 gap-2 px-4"
          onClick={() => {
            setFormKey((key) => key + 1);
            setFormOpen(true);
          }}
        >
          <Plus aria-hidden />
          {t("newEvent")}
        </Button>
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          className="size-11"
          aria-label={t("previous")}
          onClick={() => move(-1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <h2 className="min-w-0 flex-1 text-center text-lg font-semibold first-letter:uppercase">
          {heading}
        </h2>
        <Button variant="ghost" className="size-11" aria-label={t("next")} onClick={() => move(1)}>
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
          {t("today")}
        </Button>
      </div>

      <ErrorText message={error} />

      {mode === "month" && (
        <MonthGrid
          from={range.from}
          month={cursor.slice(0, 7)}
          today={today}
          selected={selected}
          occurrences={occurrences}
          onSelect={setSelected}
        />
      )}

      {mode === "month" && (
        <DaySection
          day={selected}
          today={today}
          occurrences={onDay(occurrences, selected)}
          emptyText={t("dayEmpty")}
        />
      )}

      {mode === "week" && (
        <div className="grid gap-4 lg:grid-cols-7 lg:gap-2">
          {Array.from({ length: 7 }, (_, index) => addDays(range.from, index)).map((day) => (
            <DaySection
              key={day}
              day={day}
              today={today}
              compact
              occurrences={onDay(occurrences, day)}
              emptyText={t("dayEmpty")}
            />
          ))}
        </div>
      )}

      {mode === "agenda" &&
        (occurrences.length === 0 ? (
          <EmptyState icon={Cake} title={t("emptyTitle")} description={t("emptyDescription")} />
        ) : (
          Array.from({ length: AGENDA_DAYS }, (_, index) => addDays(range.from, index))
            .filter((day) => onDay(occurrences, day).length > 0)
            .map((day) => (
              <DaySection
                key={day}
                day={day}
                today={today}
                occurrences={onDay(occurrences, day)}
                emptyText=""
              />
            ))
        ))}

      <EventFormSheet
        key={formKey}
        open={formOpen}
        onOpenChange={setFormOpen}
        familyId={familyId}
        members={members}
        currentUserId={currentUserId}
        defaultDate={selected}
        onDone={(result) => {
          setFormOpen(false);
          router.push(eventHref({ eventId: result.id, occurrenceDate: result.occurrenceDate }));
        }}
      />
    </>
  );
}

function MonthGrid({
  from,
  month,
  today,
  selected,
  occurrences,
  onSelect,
}: {
  from: string;
  month: string;
  today: string;
  selected: string;
  occurrences: OccurrenceDto[];
  onSelect: (day: string) => void;
}) {
  const t = useTranslations("Calendar");
  const tWeekdays = useTranslations("Tasks.recurrence.weekdays");
  const format = useFormatter();
  const days = Array.from({ length: 42 }, (_, index) => addDays(from, index));

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="grid grid-cols-7 border-b text-center text-xs font-medium text-muted-foreground">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-2">
            {tWeekdays(day)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const items = onDay(occurrences, day);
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
              aria-label={
                items.length > 0 ? `${label}: ${items.map((o) => o.title).join(", ")}` : label
              }
              className={cn(
                "flex min-h-14 min-w-0 flex-col items-stretch gap-0.5 border-r border-b p-1 text-left outline-none last:border-r-0 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset md:min-h-24 [&:nth-child(7n)]:border-r-0",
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
              {/* Phones show dots; wider screens show the first titles. */}
              {items.length > 0 && (
                <span className="flex justify-center gap-0.5 md:hidden" aria-hidden>
                  {items.slice(0, 3).map((item) => (
                    <span
                      key={`${item.eventId}-${item.occurrenceDate}`}
                      className={cn(
                        "size-1.5 rounded-full",
                        item.kind === "BIRTHDAY" ? "bg-amber-500" : "bg-primary",
                      )}
                    />
                  ))}
                </span>
              )}
              <span className="hidden flex-col gap-0.5 md:flex" aria-hidden>
                {items.slice(0, 3).map((item) => (
                  <span
                    key={`${item.eventId}-${item.occurrenceDate}`}
                    className={cn(
                      "truncate rounded px-1 text-xs",
                      item.kind === "BIRTHDAY"
                        ? "bg-amber-500/15 text-amber-900 dark:text-amber-200"
                        : "bg-primary/10 text-foreground",
                    )}
                  >
                    {item.startTime && item.startDate === day ? `${item.startTime} ` : ""}
                    {item.title}
                  </span>
                ))}
                {items.length > 3 && (
                  <span className="px-1 text-xs text-muted-foreground">
                    {t("more", { count: items.length - 3 })}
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

function DaySection({
  day,
  today,
  occurrences,
  emptyText,
  compact = false,
}: {
  day: string;
  today: string;
  occurrences: OccurrenceDto[];
  emptyText: string;
  compact?: boolean;
}) {
  const format = useFormatter();
  const t = useTranslations("Calendar");
  const label = format.dateTime(new Date(`${day}T00:00:00Z`), {
    weekday: compact ? "short" : "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3
        className={cn(
          "text-base font-semibold first-letter:uppercase",
          day === today && "text-primary",
          compact && "lg:text-sm",
        )}
      >
        {day === today ? `${t("today")}, ${label}` : label}
      </h3>
      {occurrences.length === 0 ? (
        emptyText && <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {occurrences.map((occurrence) => (
            <OccurrenceRow
              key={`${occurrence.eventId}-${occurrence.occurrenceDate}`}
              occurrence={occurrence}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function OccurrenceRow({ occurrence }: { occurrence: OccurrenceDto }) {
  const t = useTranslations("Calendar");
  const time = useOccurrenceTime();
  return (
    <li>
      <Link
        href={eventHref(occurrence)}
        className="flex min-h-14 items-center gap-3 px-3 py-2 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span
          aria-hidden
          className={cn(
            "h-9 w-1 shrink-0 rounded-full",
            occurrence.kind === "BIRTHDAY" ? "bg-amber-500" : "bg-primary",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium break-words">
            {occurrence.kind === "BIRTHDAY" && (
              <Cake aria-hidden className="mr-1 inline size-4 align-[-2px] text-amber-600" />
            )}
            {occurrence.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{time(occurrence)}</span>
            {occurrence.age !== null && <span>{t("age", { count: occurrence.age })}</span>}
            {occurrence.recurring && occurrence.kind !== "BIRTHDAY" && (
              <span className="inline-flex items-center gap-1">
                <Repeat aria-hidden className="size-3" />
                {t("recurring")}
              </span>
            )}
            {occurrence.visibility === "PRIVATE" && (
              <span className="inline-flex items-center gap-1">
                <Lock aria-hidden className="size-3" />
                {t("private")}
              </span>
            )}
            {occurrence.participants.length > 0 && (
              <span>{occurrence.participants.map((p) => p.name).join(", ")}</span>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
