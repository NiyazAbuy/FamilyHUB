import { describe, expect, it } from "vitest";

import {
  dueState,
  nextInstanceDate,
  nextOccurrence,
  parseRule,
  dueReminderTimes,
  serializeRule,
  weekdayOf,
  zonedToUtc,
} from "@/lib/tasks";

describe("recurrence rules", () => {
  it("round-trips the RRULE subset", () => {
    const rule = { freq: "WEEKLY" as const, interval: 2, byDay: ["FR" as const, "MO" as const] };
    expect(serializeRule(rule)).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR");
    expect(parseRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      byDay: ["MO", "FR"],
    });
    expect(() => parseRule("FREQ=HOURLY")).toThrow();
    expect(() => parseRule("FREQ=DAILY;INTERVAL=0")).toThrow();
  });

  it("computes daily occurrences on the interval grid", () => {
    const rule = { freq: "DAILY" as const, interval: 3 };
    expect(nextOccurrence(rule, "2026-12-01", "2026-12-01")).toBe("2026-12-04");
    expect(nextOccurrence(rule, "2026-12-01", "2026-12-05")).toBe("2026-12-07");
    expect(nextOccurrence(rule, "2026-12-01", "2026-11-20")).toBe("2026-12-01");
  });

  it("computes weekly occurrences on chosen days every N weeks", () => {
    expect(weekdayOf("2026-12-01")).toBe("TU");
    const rule = { freq: "WEEKLY" as const, interval: 2, byDay: ["TU" as const, "TH" as const] };
    expect(nextOccurrence(rule, "2026-12-01", "2026-12-01")).toBe("2026-12-03");
    // The following week is skipped.
    expect(nextOccurrence(rule, "2026-12-01", "2026-12-03")).toBe("2026-12-15");
    expect(nextOccurrence({ freq: "WEEKLY", interval: 1 }, "2026-12-01", "2026-12-01")).toBe(
      "2026-12-08",
    );
  });

  it("clamps monthly and yearly occurrences to short months", () => {
    const monthly = { freq: "MONTHLY" as const, interval: 1 };
    expect(nextOccurrence(monthly, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(monthly, "2027-01-31", "2027-02-28")).toBe("2027-03-31");
    const yearly = { freq: "YEARLY" as const, interval: 1 };
    expect(nextOccurrence(yearly, "2028-02-29", "2028-02-29")).toBe("2029-02-28");
    expect(nextOccurrence(yearly, "2028-02-29", "2031-06-01")).toBe("2032-02-29");
  });

  it("does not schedule the next instance in the past", () => {
    const daily = { freq: "DAILY" as const, interval: 1 };
    const current = { occurrenceDate: "2026-11-20", dueDate: "2026-11-20" };
    expect(nextInstanceDate(daily, "2026-11-01", current, "2026-12-01")).toBe("2026-12-01");
    const weekly = { freq: "WEEKLY" as const, interval: 1 };
    expect(nextInstanceDate(weekly, "2026-11-02", current, "2026-12-01")).toBe("2026-12-07");
  });
});

describe("due dates", () => {
  it("converts family wall-clock time to UTC, including DST", () => {
    expect(zonedToUtc("2026-12-01", "18:00", "Europe/Moscow").toISOString()).toBe(
      "2026-12-01T15:00:00.000Z",
    );
    expect(zonedToUtc("2026-07-01", "09:00", "Europe/Berlin").toISOString()).toBe(
      "2026-07-01T07:00:00.000Z",
    );
    expect(zonedToUtc("2026-12-01", "09:00", "Europe/Berlin").toISOString()).toBe(
      "2026-12-01T08:00:00.000Z",
    );
  });

  it("classifies due dates", () => {
    const open = { status: "NEW" as const, dueTime: null };
    expect(dueState({ ...open, dueDate: null }, "2026-12-01", "10:00")).toBe("NONE");
    expect(dueState({ ...open, dueDate: "2026-11-30" }, "2026-12-01", "10:00")).toBe("OVERDUE");
    expect(dueState({ ...open, dueDate: "2026-12-01" }, "2026-12-01", "23:59")).toBe("TODAY");
    expect(
      dueState({ ...open, dueDate: "2026-12-01", dueTime: "09:30" }, "2026-12-01", "10:00"),
    ).toBe("OVERDUE");
    expect(dueState({ ...open, dueDate: "2026-12-08" }, "2026-12-01", "10:00")).toBe("UPCOMING");
    expect(dueState({ ...open, dueDate: "2026-12-09" }, "2026-12-01", "10:00")).toBe("LATER");
    expect(
      dueState(
        { status: "COMPLETED", dueDate: "2026-11-30", dueTime: null },
        "2026-12-01",
        "10:00",
      ),
    ).not.toBe("OVERDUE");
  });

  it("makes due-date reminders more frequent towards the deadline", () => {
    const now = new Date("2026-12-01T05:00:00Z"); // 08:00 Moscow
    const utc = (day: string, times: string[]) => times.map((time) => `${day}T${time}:00.000Z`);
    const iso = (dates: Date[]) => dates.map((date) => date.toISOString());
    // All-day task due today: morning, lunch, then more and more often until
    // 22:45 Moscow (before the default quiet hours).
    expect(iso(dueReminderTimes("2026-12-01", null, "Europe/Moscow", now))).toEqual(
      utc("2026-12-01", [
        "06:00",
        "10:00",
        "13:00",
        "15:00",
        "16:30",
        "17:30",
        "18:15",
        "18:45",
        "19:15",
        "19:45",
      ]),
    );
    // Timed task due 18:00 Moscow: 09:00 and 13:00, then 3 h, 1 h, 30 min,
    // 10 min before and at 18:00, then the day's evening slots.
    expect(iso(dueReminderTimes("2026-12-01", "18:00", "Europe/Moscow", now))).toEqual(
      utc("2026-12-01", [
        "06:00",
        "10:00",
        "12:00",
        "14:00",
        "14:30",
        "14:50",
        "15:00",
        "16:30",
        "17:30",
        "18:15",
        "18:45",
        "19:15",
        "19:45",
      ]),
    );
    // Due 10:00: no morning slot before "3 hours before"; after the deadline
    // the day's slots resume from 13:00.
    expect(iso(dueReminderTimes("2026-12-02", "10:00", "Europe/Moscow", now))).toEqual(
      utc("2026-12-02", [
        "04:00",
        "06:00",
        "06:30",
        "06:50",
        "07:00",
        "10:00",
        "13:00",
        "15:00",
        "16:30",
        "17:30",
        "18:15",
        "18:45",
        "19:15",
        "19:45",
      ]),
    );
    // Past reminder times are skipped.
    const evening = new Date("2026-12-01T19:10:00Z"); // 22:10 Moscow
    expect(iso(dueReminderTimes("2026-12-01", null, "Europe/Moscow", evening))).toEqual(
      utc("2026-12-01", ["19:15", "19:45"]),
    );
  });
});
