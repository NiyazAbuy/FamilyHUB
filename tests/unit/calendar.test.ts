import { describe, expect, it } from "vitest";

import {
  ageOn,
  localParts,
  occurrenceAfter,
  occurrenceDates,
  occurrenceTiming,
  rangeFor,
  reminderFireAt,
  spanDays,
} from "@/lib/calendar";
import { parseRule, serializeRule } from "@/lib/tasks";

describe("series expansion", () => {
  const daily = { freq: "DAILY" as const, interval: 1 };

  it("lists occurrences inside a range and honours UNTIL", () => {
    expect(occurrenceDates(daily, "2030-01-01", "2030-01-30", "2030-02-02")).toEqual([
      "2030-01-30",
      "2030-01-31",
      "2030-02-01",
      "2030-02-02",
    ]);
    const ended = { ...daily, until: "2030-01-31" };
    expect(occurrenceDates(ended, "2030-01-01", "2030-01-30", "2030-02-02")).toEqual([
      "2030-01-30",
      "2030-01-31",
    ]);
    expect(occurrenceAfter(ended, "2030-01-01", "2030-01-31")).toBeNull();
    expect(occurrenceDates(null, "2030-01-05", "2030-01-01", "2030-01-31")).toEqual(["2030-01-05"]);
  });

  it("round-trips UNTIL in the stored rule", () => {
    const rule = {
      freq: "WEEKLY" as const,
      interval: 1,
      byDay: ["MO" as const],
      until: "2030-03-31",
    };
    expect(serializeRule(rule)).toBe("FREQ=WEEKLY;INTERVAL=1;BYDAY=MO;UNTIL=20300331");
    expect(parseRule(serializeRule(rule))).toEqual(rule);
  });
});

describe("occurrence timing", () => {
  it("keeps the local start time of timed occurrences across DST", () => {
    const timing = {
      allDay: false as const,
      startAt: new Date("2030-03-25T08:00:00Z"), // 09:00 CET
      endAt: new Date("2030-03-25T09:30:00Z"),
      timeZone: "Europe/Berlin",
    };
    const after = occurrenceTiming(timing, "2030-03-25", "2030-04-01");
    expect(after.allDay).toBe(false);
    if (!after.allDay) {
      expect(after.startAt.toISOString()).toBe("2030-04-01T07:00:00.000Z"); // 09:00 CEST
      expect(after.endAt.getTime() - after.startAt.getTime()).toBe(90 * 60_000);
    }
  });

  it("moves multi-day all-day occurrences as whole dates", () => {
    const timing = { allDay: true as const, startDate: "2030-07-01", endDate: "2030-07-03" };
    expect(occurrenceTiming(timing, "2030-07-01", "2031-07-01")).toEqual({
      allDay: true,
      startDate: "2031-07-01",
      endDate: "2031-07-03",
    });
    expect(spanDays(timing)).toBe(2);
  });

  it("computes reminder times", () => {
    const timed = {
      allDay: false as const,
      startAt: new Date("2030-05-10T15:00:00Z"),
      endAt: new Date("2030-05-10T16:00:00Z"),
      timeZone: "Europe/Moscow",
    };
    expect(reminderFireAt(timed, 60, "Europe/Moscow").toISOString()).toBe(
      "2030-05-10T14:00:00.000Z",
    );
    const allDay = { allDay: true as const, startDate: "2030-05-10", endDate: "2030-05-10" };
    // 09:00 Moscow on the day, and the day before.
    expect(reminderFireAt(allDay, 0, "Europe/Moscow").toISOString()).toBe(
      "2030-05-10T06:00:00.000Z",
    );
    expect(reminderFireAt(allDay, 1440, "Europe/Moscow").toISOString()).toBe(
      "2030-05-09T06:00:00.000Z",
    );
  });

  it("reads local dates and times", () => {
    expect(localParts(new Date("2030-12-31T22:30:00Z"), "Europe/Moscow")).toEqual({
      date: "2031-01-01",
      time: "01:30",
    });
  });
});

describe("views and birthdays", () => {
  it("covers six weeks for a month, a week, or 30 days", () => {
    expect(rangeFor("month", "2030-05-17")).toEqual({ from: "2030-04-29", to: "2030-06-09" });
    expect(rangeFor("week", "2030-05-17")).toEqual({ from: "2030-05-13", to: "2030-05-19" });
    expect(rangeFor("agenda", "2030-05-17")).toEqual({ from: "2030-05-17", to: "2030-06-15" });
  });

  it("computes the age on a birthday", () => {
    expect(ageOn("2030-02-28", 1950)).toBe(80);
    expect(ageOn("2030-02-28", null)).toBeNull();
  });
});
