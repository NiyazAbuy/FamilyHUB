import { describe, expect, it } from "vitest";

import { dueSlot, isQuietAt, isQuietTime, quietHoursEnd } from "@/lib/notifications";
import { OVERDUE_REMINDER_TIMES } from "@/lib/tasks";

describe("quiet hours", () => {
  const night = { start: "23:00", end: "08:00" };

  it("handles hours that cross midnight and hours within a day", () => {
    expect(isQuietTime("23:00", night)).toBe(true);
    expect(isQuietTime("03:15", night)).toBe(true);
    expect(isQuietTime("07:59", night)).toBe(true);
    expect(isQuietTime("08:00", night)).toBe(false);
    expect(isQuietTime("22:59", night)).toBe(false);
    // PostgreSQL returns seconds too.
    expect(isQuietTime("23:30:00", { start: "23:00:00", end: "08:00:00" })).toBe(true);

    const nap = { start: "13:00", end: "15:00" };
    expect(isQuietTime("14:00", nap)).toBe(true);
    expect(isQuietTime("15:00", nap)).toBe(false);
    expect(isQuietTime("12:00", nap)).toBe(false);
  });

  it("uses the family's time zone and finds when the quiet hours end", () => {
    // 21:30 UTC = 00:30 Moscow.
    const now = new Date("2026-12-01T21:30:00Z");
    expect(isQuietAt(now, "Europe/Moscow", night)).toBe(true);
    expect(isQuietAt(now, "Europe/London", night)).toBe(false);
    expect(isQuietAt(now, "Europe/Moscow", null)).toBe(false);
    // Ends at 08:00 Moscow on 2 December.
    expect(quietHoursEnd(now, "Europe/Moscow", night).toISOString()).toBe(
      "2026-12-02T05:00:00.000Z",
    );
    // Before midnight it ends the next morning.
    const late = new Date("2026-12-01T20:30:00Z"); // 23:30 Moscow
    expect(quietHoursEnd(late, "Europe/Moscow", night).toISOString()).toBe(
      "2026-12-02T05:00:00.000Z",
    );
  });
});

describe("scheduled slots", () => {
  it("picks the latest due slot within the grace period", () => {
    // 13:10 Moscow: the 13:00 overdue reminder is due.
    expect(
      dueSlot(new Date("2026-12-01T10:10:00Z"), "Europe/Moscow", OVERDUE_REMINDER_TIMES),
    ).toEqual({ date: "2026-12-01", time: "13:00", at: new Date("2026-12-01T10:00:00Z") });
    // 13:45 Moscow: too late for 13:00, too early for 17:00.
    expect(
      dueSlot(new Date("2026-12-01T10:45:00Z"), "Europe/Moscow", OVERDUE_REMINDER_TIMES),
    ).toBeNull();
    // Before the first slot of the day.
    expect(dueSlot(new Date("2026-12-01T04:00:00Z"), "Europe/Moscow", ["08:00"])).toBeNull();
  });
});
