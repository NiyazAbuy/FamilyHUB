import { describe, expect, it } from "vitest";

import { barcodeSchema, isBarcode, parseOpenFoodFacts } from "@/lib/barcode";

describe("barcodeSchema", () => {
  it("accepts EAN-13, EAN-8, UPC-A and ITF-14 digits", () => {
    for (const code of ["4601234567890", "46012345", "012345678905", "14601234567897"]) {
      expect(barcodeSchema.parse(code)).toBe(code);
      expect(isBarcode(code)).toBe(true);
    }
  });

  it("rejects letters, spaces, and codes of the wrong length", () => {
    for (const code of ["46012A4567890", "46012 34567890", "12345", "123456789012345", ""]) {
      expect(barcodeSchema.safeParse(code).success).toBe(false);
      expect(isBarcode(code)).toBe(false);
    }
  });
});

describe("parseOpenFoodFacts", () => {
  it("prefers the Russian name and appends the pack size", () => {
    expect(
      parseOpenFoodFacts({
        status: 1,
        product: {
          product_name_ru: "Молоко Простоквашино 2,5%",
          product_name: "Milk",
          brands: "Простоквашино, Danone",
          quantity: "930 мл",
        },
      }),
    ).toBe("Молоко Простоквашино 2,5% 930 мл");
  });

  it("adds the first brand when the name lacks it", () => {
    expect(
      parseOpenFoodFacts({
        status: 1,
        product: { product_name: "Гречка   ядрица", brands: "Мистраль,Увелка" },
      }),
    ).toBe("Гречка ядрица Мистраль");
  });

  it("returns null for unknown products and malformed answers", () => {
    expect(parseOpenFoodFacts({ status: 0, status_verbose: "product not found" })).toBeNull();
    expect(parseOpenFoodFacts({ status: 1, product: { product_name: "  " } })).toBeNull();
    expect(parseOpenFoodFacts("not json")).toBeNull();
    expect(parseOpenFoodFacts(null)).toBeNull();
  });

  it("keeps names within the catalog limit", () => {
    const name = parseOpenFoodFacts({ status: 1, product: { product_name: "x".repeat(400) } });
    expect(name).toHaveLength(200);
  });
});
