import { describe, expect, it } from "vitest";

import {
  addMonths,
  fromCents,
  moneySchema,
  monthRange,
  percentOf,
  sumMoney,
  toCents,
} from "@/lib/finance";

describe("money", () => {
  it("parses Russian input exactly", () => {
    expect(moneySchema.parse("1 250,50")).toBe("1250.5");
    expect(moneySchema.parse("0,1")).toBe("0.1");
    expect(moneySchema.parse(99)).toBe("99");
    expect(moneySchema.safeParse("0").success).toBe(false);
    expect(moneySchema.safeParse("1,999").success).toBe(false);
    expect(moneySchema.safeParse("-5").success).toBe(false);
  });

  it("adds without floating-point errors", () => {
    expect(sumMoney(["0.1", "0.2"])).toBe("0.3");
    expect(sumMoney(["999999999999.99", "0.01"])).toBe("1000000000000");
    expect(fromCents(toCents("12.30"))).toBe("12.3");
    expect(fromCents(-150n)).toBe("-1.5");
  });

  it("computes budget percentages", () => {
    expect(percentOf("0.3", "0.6")).toBe(50);
    expect(percentOf("150", "100")).toBe(150);
    expect(percentOf("1", "0")).toBe(0);
  });
});

describe("months", () => {
  it("finds month bounds and moves across years", () => {
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2027-12")).toEqual({ from: "2027-12-01", to: "2027-12-31" });
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2027-11", 3)).toBe("2028-02");
  });
});
