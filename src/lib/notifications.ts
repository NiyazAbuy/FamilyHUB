import { localParts } from "./calendar";
import { addDays } from "./inventory";
import { zonedToUtc } from "./tasks";

// Shared by the server and the browser (no server-only imports here).
//
// Quiet hours and the morning summary (Phase 12C). Times are "HH:MM"
// wall-clock times in the family's time zone; quiet hours may cross midnight
// (23:00–08:00).

export const DEFAULT_DIGEST_TIME = "08:00";
export const DEFAULT_QUIET_START = "23:00";
export const DEFAULT_QUIET_END = "08:00";

// How late a scheduled message may still go out after its slot (a worker
// that was down sends nothing stale).
export const SCHEDULE_GRACE_MS = 30 * 60_000;
// New shopping items are collected this long into one message.
export const SHOPPING_COLLECT_MS = 5 * 60_000;

export type QuietHours = { start: string; end: string };

// "08:00:00" from PostgreSQL → "08:00".
export const shortClock = (time: string) => time.slice(0, 5);

export function isQuietTime(localTime: string, quiet: QuietHours): boolean {
  const time = shortClock(localTime);
  const start = shortClock(quiet.start);
  const end = shortClock(quiet.end);
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}

export function isQuietAt(now: Date, timeZone: string, quiet: QuietHours | null): boolean {
  return quiet !== null && isQuietTime(localParts(now, timeZone).time, quiet);
}

// The first instant after `now` when the quiet hours end.
export function quietHoursEnd(now: Date, timeZone: string, quiet: QuietHours): Date {
  const today = localParts(now, timeZone).date;
  const end = shortClock(quiet.end);
  const sameDay = zonedToUtc(today, end, timeZone);
  return sameDay.getTime() > now.getTime() ? sameDay : zonedToUtc(addDays(today, 1), end, timeZone);
}

// The latest slot of `times` on the local day of `now` that is due and not
// older than the grace period, or null.
export function dueSlot(
  now: Date,
  timeZone: string,
  times: readonly string[],
): { date: string; time: string; at: Date } | null {
  const date = localParts(now, timeZone).date;
  let found: { date: string; time: string; at: Date } | null = null;
  for (const time of times) {
    const at = zonedToUtc(date, time, timeZone);
    const age = now.getTime() - at.getTime();
    if (age >= 0 && age < SCHEDULE_GRACE_MS) found = { date, time, at };
  }
  return found;
}
