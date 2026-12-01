import { describe, expect, it } from "vitest";

import {
  addDays,
  addQuantities,
  compareQuantities,
  expiryState,
  fromThousandths,
  subtractQuantities,
  todayIn,
  toThousandths,
} from "@/lib/inventory";

describe("exact quantity arithmetic", () => {
  it("adds and subtracts without floating-point errors", () => {
    expect(addQuantities("0.1", "0.2")).toBe("0.3");
    expect(subtractQuantities("1", "0.001")).toBe("0.999");
    expect(subtractQuantities("2", "3.5")).toBe("-1.5");
    expect(addQuantities("999999999.999", "0")).toBe("999999999.999");
  });

  it("round-trips through thousandths", () => {
    for (const value of ["0", "1", "1.5", "0.001", "-2.25", "123456.789"]) {
      expect(fromThousandths(toThousandths(value))).toBe(value);
    }
  });

  it("compares quantities", () => {
    expect(compareQuantities("1.5", "1.50")).toBe(0);
    expect(compareQuantities("2", "10")).toBe(-1);
    expect(compareQuantities("0.001", "0")).toBe(1);
  });
});

describe("expiration", () => {
  it("uses the calendar day of the family's time zone", () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Moscow (UTC+3).
    const instant = new Date("2026-12-31T22:30:00Z");
    expect(todayIn("Europe/Moscow", instant)).toBe("2027-01-01");
    expect(todayIn("Europe/Kaliningrad", instant)).toBe("2027-01-01");
    expect(todayIn("UTC", instant)).toBe("2026-12-31");
  });

  it("classifies expiration dates", () => {
    const today = "2026-12-01";
    expect(expiryState(null, today)).toBe("NONE");
    expect(expiryState("2026-11-30", today)).toBe("EXPIRED");
    expect(expiryState("2026-12-01", today)).toBe("SOON");
    expect(expiryState(addDays(today, 7), today)).toBe("SOON");
    expect(expiryState(addDays(today, 8), today)).toBe("OK");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});
