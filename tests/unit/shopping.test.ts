import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import {
  normalizeDecimal,
  normalizeName,
  parseShoppingEntries,
  parseShoppingEntry,
  quantitySchema,
} from "@/lib/shopping";
import { readIdempotencyKey } from "@/lib/validation/http";

import ru from "../../messages/ru.json";

describe("quantity", () => {
  it("accepts decimal strings and numbers, including a comma separator", () => {
    expect(quantitySchema.parse("1")).toBe("1");
    expect(quantitySchema.parse("1,5")).toBe("1.5");
    expect(quantitySchema.parse(" 2.250 ")).toBe("2.25");
    expect(quantitySchema.parse(3)).toBe("3");
    expect(quantitySchema.parse("0.001")).toBe("0.001");
  });

  it("rejects zero, negatives, too many decimals, and garbage", () => {
    for (const value of ["0", "-1", "1.2345", "abc", "", "1e3", "1234567890"]) {
      expect(quantitySchema.safeParse(value).success, value).toBe(false);
    }
  });

  it("normalizes decimals for display and storage", () => {
    expect(normalizeDecimal("1.000")).toBe("1");
    expect(normalizeDecimal("0010.500")).toBe("10.5");
    expect(normalizeDecimal("0.250")).toBe("0.25");
  });
});

describe("names", () => {
  it("normalizes case, spaces, and «ё» for duplicate detection", () => {
    expect(normalizeName("  Свёкла   красная ")).toBe("свекла красная");
    expect(normalizeName("МОЛОКО")).toBe(normalizeName("молоко"));
  });
});

describe("Idempotency-Key header", () => {
  const request = (value?: string) =>
    new Request("http://localhost/api", {
      method: "POST",
      headers: value === undefined ? {} : { "Idempotency-Key": value },
    });

  it("is optional unless required", () => {
    expect(readIdempotencyKey(request())).toBeNull();
    expect(() => readIdempotencyKey(request(), { required: true })).toThrow(AppError);
  });

  it("accepts UUID-like keys and rejects malformed ones", () => {
    const key = "0f9a2c1e-1b2c-4d5e-8f90-123456789abc";
    expect(readIdempotencyKey(request(key), { required: true })).toBe(key);
    expect(() => readIdempotencyKey(request("short"))).toThrow(AppError);
    expect(() => readIdempotencyKey(request("bad key with spaces"))).toThrow(AppError);
  });
});

describe("shopping messages", () => {
  it("names every unit in Russian", () => {
    expect(Object.keys(ru.Shopping.units).sort()).toEqual(["g", "kg", "l", "ml", "pack", "pcs"]);
  });
});

describe("one-line shopping entry", () => {
  it("reads a quantity and a unit after the name", () => {
    expect(parseShoppingEntry("молоко 2 л")).toEqual({ name: "молоко", quantity: "2", unit: "l" });
    expect(parseShoppingEntry("Сыр 300г")).toEqual({ name: "Сыр", quantity: "300", unit: "g" });
    expect(parseShoppingEntry("яйца 10 шт")).toEqual({ name: "яйца", quantity: "10", unit: "pcs" });
    expect(parseShoppingEntry("мука 1,5 кг")).toEqual({
      name: "мука",
      quantity: "1.5",
      unit: "kg",
    });
    expect(parseShoppingEntry("бананы 3")).toEqual({ name: "бананы", quantity: "3", unit: null });
  });

  it("reads a quantity before the name", () => {
    expect(parseShoppingEntry("2 л молока")).toEqual({ name: "молока", quantity: "2", unit: "l" });
    expect(parseShoppingEntry("3 пачки масла")).toEqual({
      name: "масла",
      quantity: "3",
      unit: "pack",
    });
    expect(parseShoppingEntry("2 батона")).toEqual({ name: "батона", quantity: "2", unit: null });
  });

  it("keeps text that is not a quantity in the name", () => {
    expect(parseShoppingEntry("Хлеб")).toEqual({ name: "Хлеб", quantity: null, unit: null });
    expect(parseShoppingEntry("  батарейки   АА ")).toEqual({
      name: "батарейки АА",
      quantity: null,
      unit: null,
    });
    // An unknown word after the number belongs to the name.
    expect(parseShoppingEntry("Кола 0,5 Zero")).toEqual({
      name: "Кола 0,5 Zero",
      quantity: null,
      unit: null,
    });
    // Zero is not a quantity.
    expect(parseShoppingEntry("вода 0")).toEqual({ name: "вода 0", quantity: null, unit: null });
    expect(parseShoppingEntry("")).toEqual({ name: "", quantity: null, unit: null });
  });
});

describe("several shopping entries in one line", () => {
  it("splits on commas, semicolons and new lines", () => {
    expect(parseShoppingEntries("молоко 2 л, хлеб; яйца 10\nсыр")).toEqual([
      { name: "молоко", quantity: "2", unit: "l" },
      { name: "хлеб", quantity: null, unit: null },
      { name: "яйца", quantity: "10", unit: null },
      { name: "сыр", quantity: null, unit: null },
    ]);
  });

  it("keeps decimal commas and skips empty parts", () => {
    expect(parseShoppingEntries("мука 1,5 кг,, соль ,")).toEqual([
      { name: "мука", quantity: "1.5", unit: "kg" },
      { name: "соль", quantity: null, unit: null },
    ]);
  });
});
