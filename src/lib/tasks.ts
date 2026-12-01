import { addDays, todayIn } from "./inventory";

// Shared by the server and the browser (no server-only imports here).

export const TASK_STATUSES = ["NEW", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_VISIBILITIES = ["FAMILY", "PRIVATE"] as const;
export type TaskVisibility = (typeof TASK_VISIBILITIES)[number];

export const RECURRENCE_FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

// RFC 5545 weekday codes, Monday first.
export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 5000;
export const TASK_COMMENT_MAX = 4000;
export const CHECKLIST_TITLE_MAX = 200;
export const CHECKLIST_ITEMS_MAX = 100;
export const RECURRENCE_INTERVAL_MAX = 99;

// "Upcoming" tasks are due within this many days.
export const UPCOMING_DAYS = 7;
// Morning reminder time on the due day (family time zone).
export const REMINDER_ALL_DAY_TIME = "09:00";

export function isClosedStatus(status: TaskStatus): boolean {
  return status === "COMPLETED" || status === "CANCELLED";
}

// ---------------------------------------------------------------- recurrence

export type RecurrenceRule = {
  freq: RecurrenceFrequency;
  interval: number;
  // Weekly rules only; defaults to the weekday of the first occurrence.
  byDay?: Weekday[];
  // Last possible occurrence date (inclusive); used when a series is split.
  until?: string;
};

// Stored as an RFC 5545 RRULE subset: FREQ, INTERVAL and BYDAY (weekly).
export function serializeRule(rule: RecurrenceRule): string {
  const parts = [`FREQ=${rule.freq}`, `INTERVAL=${rule.interval}`];
  if (rule.freq === "WEEKLY" && rule.byDay && rule.byDay.length > 0) {
    const days = WEEKDAYS.filter((day) => rule.byDay?.includes(day));
    parts.push(`BYDAY=${days.join(",")}`);
  }
  if (rule.until) parts.push(`UNTIL=${rule.until.replaceAll("-", "")}`);
  return parts.join(";");
}

export function parseRule(rrule: string): RecurrenceRule {
  const fields = new Map(
    rrule.split(";").map((part) => {
      const [key = "", value = ""] = part.split("=");
      return [key, value] as const;
    }),
  );
  const freq = fields.get("FREQ");
  if (!RECURRENCE_FREQUENCIES.includes(freq as RecurrenceFrequency)) {
    throw new Error(`Unsupported recurrence rule: ${rrule}`);
  }
  const interval = Number(fields.get("INTERVAL") ?? "1");
  if (!Number.isInteger(interval) || interval < 1 || interval > RECURRENCE_INTERVAL_MAX) {
    throw new Error(`Unsupported recurrence interval: ${rrule}`);
  }
  const rule: RecurrenceRule = { freq: freq as RecurrenceFrequency, interval };
  const byDay = fields.get("BYDAY");
  if (rule.freq === "WEEKLY" && byDay) {
    const days = byDay.split(",");
    if (!days.every((day) => WEEKDAYS.includes(day as Weekday))) {
      throw new Error(`Unsupported weekdays: ${rrule}`);
    }
    rule.byDay = days as Weekday[];
  }
  const until = fields.get("UNTIL");
  if (until) {
    if (!/^\d{8}$/.test(until)) throw new Error(`Unsupported UNTIL: ${rrule}`);
    rule.until = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
  }
  return rule;
}

function toUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

function daysBetween(from: string, to: string): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / 86_400_000);
}

export function weekdayOf(isoDate: string): Weekday {
  // getUTCDay: 0 = Sunday.
  return WEEKDAYS[(toUtcDate(isoDate).getUTCDay() + 6) % 7] as Weekday;
}

function mondayOf(isoDate: string): string {
  return addDays(isoDate, -WEEKDAYS.indexOf(weekdayOf(isoDate)));
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

// The anchor's day of month in a month `offset` months later; days missing in
// a short month (31st, 29 Feb) fall on that month's last day.
function monthlyCandidate(anchor: string, offset: number): string {
  const base = toUtcDate(anchor);
  const total = base.getUTCMonth() + offset;
  const year = base.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const day = Math.min(base.getUTCDate(), daysInMonth(year, month));
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

// First occurrence of the series strictly after `after`. `anchor` is the first
// occurrence (DTSTART).
export function nextOccurrence(rule: RecurrenceRule, anchor: string, after: string): string {
  if (after < anchor) {
    // A weekly series may start on a day that is not in BYDAY.
    return rule.freq === "WEEKLY" ? nextWeekly(rule, anchor, addDays(anchor, -1)) : anchor;
  }
  switch (rule.freq) {
    case "DAILY": {
      const steps = Math.floor(daysBetween(anchor, after) / rule.interval) + 1;
      return addDays(anchor, steps * rule.interval);
    }
    case "WEEKLY":
      return nextWeekly(rule, anchor, after);
    case "MONTHLY":
    case "YEARLY": {
      const step = rule.freq === "MONTHLY" ? rule.interval : rule.interval * 12;
      const from = toUtcDate(anchor);
      const to = toUtcDate(after);
      const months =
        (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
      for (let k = Math.max(0, Math.floor(months / step) - 1); ; k += 1) {
        const candidate = monthlyCandidate(anchor, k * step);
        if (candidate > after) return candidate;
      }
    }
  }
}

function nextWeekly(rule: RecurrenceRule, anchor: string, after: string): string {
  const days = rule.byDay && rule.byDay.length > 0 ? rule.byDay : [weekdayOf(anchor)];
  const anchorWeek = mondayOf(anchor);
  // Within interval × 7 days plus one week every pattern repeats.
  for (let offset = 1; offset <= rule.interval * 7 + 7; offset += 1) {
    const candidate = addDays(after, offset);
    if (candidate < anchor) continue;
    const weeks = daysBetween(anchorWeek, mondayOf(candidate)) / 7;
    if (weeks % rule.interval === 0 && days.includes(weekdayOf(candidate))) return candidate;
  }
  throw new Error("Weekly recurrence has no occurrence");
}

// The next instance of a recurring task when the current one is closed: after
// its occurrence and due dates, and not in the past (an overdue daily chore
// continues today, not on a missed day).
export function nextInstanceDate(
  rule: RecurrenceRule,
  anchor: string,
  current: { occurrenceDate: string; dueDate: string | null },
  today: string,
): string {
  const after = [current.occurrenceDate, current.dueDate ?? "", addDays(today, -1)].sort().at(-1);
  return nextOccurrence(rule, anchor, after ?? current.occurrenceDate);
}

// ---------------------------------------------------------------- due dates

// Wall-clock time (HH:MM, 24h) of `now` in the given time zone.
export function nowTimeIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

function offsetMs(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

// UTC instant of a local date and time in the given time zone.
export function zonedToUtc(isoDate: string, time: string, timeZone: string): Date {
  const guess = Date.parse(`${isoDate}T${time}:00Z`);
  const first = guess - offsetMs(guess, timeZone);
  // Re-evaluate the offset at the result (handles DST transitions).
  return new Date(guess - offsetMs(first, timeZone));
}

export type DueState = "OVERDUE" | "TODAY" | "UPCOMING" | "LATER" | "NONE";

export function dueState(
  task: { status: TaskStatus; dueDate: string | null; dueTime: string | null },
  today: string,
  nowTime: string,
): DueState {
  if (!task.dueDate) return "NONE";
  if (!isClosedStatus(task.status)) {
    if (task.dueDate < today) return "OVERDUE";
    if (task.dueDate === today && task.dueTime !== null && task.dueTime < nowTime) {
      return "OVERDUE";
    }
  }
  if (task.dueDate === today) return "TODAY";
  if (task.dueDate > today && task.dueDate <= addDays(today, UPCOMING_DAYS)) return "UPCOMING";
  return task.dueDate < today ? "NONE" : "LATER";
}

// Reminders become more frequent as the deadline approaches (owner request,
// Phase 7). All-day tasks are due at the end of their day; times are wall-clock
// times in the family's time zone.
export const ALL_DAY_REMINDER_TIMES = [
  "09:00",
  "15:00",
  "19:00",
  "21:00",
  "22:00",
  "23:00",
  "23:30",
];
export const TIMED_REMINDER_LEAD_MINUTES = [180, 60, 30, 10];

// Future reminder instants for a due date, earliest first.
export function dueReminderTimes(
  dueDate: string,
  dueTime: string | null,
  timeZone: string,
  now: Date = new Date(),
): Date[] {
  let times: Date[];
  if (dueTime) {
    const due = zonedToUtc(dueDate, dueTime, timeZone);
    const leads = TIMED_REMINDER_LEAD_MINUTES.map(
      (minutes) => new Date(due.getTime() - minutes * 60_000),
    );
    const morning = zonedToUtc(dueDate, REMINDER_ALL_DAY_TIME, timeZone);
    times = morning.getTime() < (leads[0]?.getTime() ?? 0) ? [morning, ...leads] : leads;
  } else {
    times = ALL_DAY_REMINDER_TIMES.map((time) => zonedToUtc(dueDate, time, timeZone));
  }
  return times.filter((time) => time.getTime() > now.getTime());
}

export { todayIn };
