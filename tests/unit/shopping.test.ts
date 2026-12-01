import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { normalizeDecimal, normalizeName, quantitySchema } from "@/lib/shopping";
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
