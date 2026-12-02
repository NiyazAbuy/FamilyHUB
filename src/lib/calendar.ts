import { addDays } from "./inventory";
import { nextOccurrence, WEEKDAYS, weekdayOf, zonedToUtc, type RecurrenceRule } from "./tasks";

// Shared by the server and the browser (no server-only imports here).

export const EVENT_KINDS = ["EVENT", "BIRTHDAY"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EDIT_SCOPES = ["THIS_OCCURRENCE", "THIS_AND_FUTURE", "ALL"] as const;
export type EditScope = (typeof EDIT_SCOPES)[number];

export const EVENT_TITLE_MAX = 200;
export const EVENT_DESCRIPTION_MAX = 5000;
export const REMINDER_TITLE_MAX = 200;
// Longest range one events request may expand (a month view shows 6 weeks).
export const EVENT_RANGE_MAX_DAYS = 62;
// Safety cap on expanded occurrences per series and request.
const OCCURRENCE_LIMIT = 500;

// Reminder offsets in minutes before the start. All-day events are reminded at
// ALL_DAY_REMINDER_TIME of the day `offset` days before.
export const TIMED_REMINDER_OFFSETS = [0, 10, 60, 1440, 10080] as const;
export const ALL_DAY_REMINDER_OFFSETS = [0, 1440, 10080] as const;
export const ALL_DAY_REMINDER_TIME = "09:00";
export const EVENT_REMINDERS_MAX = 5;

// Local calendar date and wall-clock time of an instant in a time zone.
export function localParts(instant: Date, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// Occurrence dates of a series within [from, to] (inclusive), honouring UNTIL.
// A non-recurring event has the single occurrence `anchor`.
export function occurrenceDates(
  rule: RecurrenceRule | null,
  anchor: string,
  from: string,
  to: string,
): string[] {
  if (!rule) return anchor >= from && anchor <= to ? [anchor] : [];
  const last = rule.until && rule.until < to ? rule.until : to;
  const dates: string[] = [];
  let current = anchor >= from ? anchor : nextOccurrence(rule, anchor, addDays(from, -1));
  while (current <= last && dates.length < OCCURRENCE_LIMIT) {
    dates.push(current);
    current = nextOccurrence(rule, anchor, current);
  }
  return dates;
}

// First occurrence strictly after `after`, or null when the series has ended.
export function occurrenceAfter(
  rule: RecurrenceRule | null,
  anchor: string,
  after: string,
): string | null {
  if (!rule) return anchor > after ? anchor : null;
  const next = after < anchor ? anchor : nextOccurrence(rule, anchor, after);
  return rule.until && next > rule.until ? null : next;
}

export type EventTiming =
  | { allDay: true; startDate: string; endDate: string }
  | { allDay: false; startAt: Date; endAt: Date; timeZone: string };

// Start and end of one occurrence. Timed events keep their wall-clock time in
// the event's time zone (09:00 stays 09:00 across DST changes); all-day events
// are plain dates and never shift.
export function occurrenceTiming(timing: EventTiming, anchor: string, date: string): EventTiming {
  if (timing.allDay) {
    const length = daysBetween(timing.startDate, timing.endDate);
    return { allDay: true, startDate: date, endDate: addDays(date, length) };
  }
  if (date === anchor) return timing;
  const { time } = localParts(timing.startAt, timing.timeZone);
  const startAt = zonedToUtc(date, time, timing.timeZone);
  const duration = timing.endAt.getTime() - timing.startAt.getTime();
  return { ...timing, startAt, endAt: new Date(startAt.getTime() + duration) };
}

// How many days an occurrence spans, so a range query can include occurrences
// that started before the range but are still running.
export function spanDays(timing: EventTiming): number {
  if (timing.allDay) return daysBetween(timing.startDate, timing.endDate);
  const start = localParts(timing.startAt, timing.timeZone).date;
  const end = localParts(timing.endAt, timing.timeZone).date;
  return Math.max(0, daysBetween(start, end));
}

export function reminderFireAt(timing: EventTiming, offsetMinutes: number, timeZone: string): Date {
  if (timing.allDay) {
    const day = addDays(timing.startDate, -Math.round(offsetMinutes / 1440));
    return zonedToUtc(day, ALL_DAY_REMINDER_TIME, timeZone);
  }
  return new Date(timing.startAt.getTime() - offsetMinutes * 60_000);
}

// Age reached on a birthday occurrence, when the birth year is known.
export function ageOn(occurrenceDate: string, birthYear: number | null): number | null {
  if (birthYear === null) return null;
  const age = Number(occurrenceDate.slice(0, 4)) - birthYear;
  return age >= 0 ? age : null;
}

// ---------------------------------------------------------------- views

export type CalendarMode = "month" | "week" | "agenda";
export const CALENDAR_MODES: CalendarMode[] = ["month", "week", "agenda"];
export const AGENDA_DAYS = 30;

function mondayOf(date: string) {
  return addDays(date, -WEEKDAYS.indexOf(weekdayOf(date)));
}

export function firstOfMonth(date: string) {
  return `${date.slice(0, 7)}-01`;
}

export function shiftMonth(date: string, months: number) {
  const base = new Date(`${firstOfMonth(date)}T00:00:00Z`);
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString().slice(0, 10);
}

// Dates a view shows: six whole weeks for a month, Monday to Sunday for a
// week, and 30 days for the list.
export function rangeFor(mode: CalendarMode, cursor: string) {
  if (mode === "month") {
    const from = mondayOf(firstOfMonth(cursor));
    return { from, to: addDays(from, 41) };
  }
  if (mode === "week") {
    const from = mondayOf(cursor);
    return { from, to: addDays(from, 6) };
  }
  return { from: cursor, to: addDays(cursor, AGENDA_DAYS - 1) };
}

// «План» shows this many days ahead, and twice as many after «Показать ещё»
// (the events API serves at most EVENT_RANGE_MAX_DAYS per request).
export const PLAN_FEED_DAYS = 30;

// «Сегодня» shows events and birthdays this many days ahead.
export const TODAY_UPCOMING_DAYS = 14;
