import { describe, expect, it } from "vitest";

import { ACTIVITY_ACTIONS } from "@/lib/activity";
import { REALTIME_ENTITIES } from "@/lib/realtime";
import {
  createWishSchema,
  personListSchema,
  updateWishSchema,
  urlHost,
  wishUrlSchema,
} from "@/lib/wishlist";

describe("wishUrlSchema", () => {
  it("adds https:// to a link typed without a scheme", () => {
    expect(wishUrlSchema.parse("ozon.ru/t/abc")).toBe("https://ozon.ru/t/abc");
    expect(wishUrlSchema.parse("  www.wildberries.ru/catalog/1  ")).toBe(
      "https://www.wildberries.ru/catalog/1",
    );
  });

  it("keeps http and https links", () => {
    expect(wishUrlSchema.parse("http://shop.example/item")).toBe("http://shop.example/item");
    expect(wishUrlSchema.parse("https://shop.example/item?a=1")).toBe(
      "https://shop.example/item?a=1",
    );
  });

  it("rejects other schemes, non-links and overlong links", () => {
    expect(wishUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(wishUrlSchema.safeParse("ftp://files.example/x").success).toBe(false);
    expect(wishUrlSchema.safeParse("просто текст").success).toBe(false);
    expect(wishUrlSchema.safeParse(`https://a.example/${"x".repeat(2000)}`).success).toBe(false);
  });
});

describe("createWishSchema", () => {
  it("reads a price with spaces and a comma", () => {
    const wish = createWishSchema.parse({ title: "Наушники", price: "1 250,50" });
    expect(wish.price).toBe("1250.5");
  });

  it("allows a wish with only a title", () => {
    expect(createWishSchema.parse({ title: "Книга" })).toEqual({
      title: "Книга",
      price: null,
      url: null,
      comment: null,
    });
  });

  it("treats empty optional fields as absent", () => {
    expect(createWishSchema.parse({ title: "Книга", price: "", url: " ", comment: "" })).toEqual({
      title: "Книга",
      price: null,
      url: null,
      comment: null,
    });
  });

  it("rejects an empty or overlong title and an overlong comment", () => {
    expect(createWishSchema.safeParse({ title: "  " }).success).toBe(false);
    expect(createWishSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
    expect(createWishSchema.safeParse({ title: "a", comment: "x".repeat(1001) }).success).toBe(
      false,
    );
  });

  it("rejects a price beyond the stored NUMERIC(12,2)", () => {
    expect(createWishSchema.safeParse({ title: "a", price: "9999999999.99" }).success).toBe(true);
    expect(createWishSchema.safeParse({ title: "a", price: "10000000000" }).success).toBe(false);
  });

  it("rejects a zero or negative price", () => {
    expect(createWishSchema.safeParse({ title: "a", price: "0" }).success).toBe(false);
    expect(createWishSchema.safeParse({ title: "a", price: "-5" }).success).toBe(false);
  });
});

describe("updateWishSchema", () => {
  it("needs a version and accepts a status change alone", () => {
    expect(updateWishSchema.parse({ version: 2, status: "RECEIVED" })).toEqual({
      version: 2,
      status: "RECEIVED",
    });
    expect(updateWishSchema.safeParse({ status: "RECEIVED" }).success).toBe(false);
  });
});

describe("personListSchema", () => {
  it("trims the name and limits it to 60 characters", () => {
    expect(personListSchema.parse({ personName: "  Сын " })).toEqual({ personName: "Сын" });
    expect(personListSchema.safeParse({ personName: "x".repeat(61) }).success).toBe(false);
  });
});

describe("urlHost", () => {
  it("shows the shop's host without www", () => {
    expect(urlHost("https://www.ozon.ru/t/abc")).toBe("ozon.ru");
    expect(urlHost("http://shop.example:8080/x")).toBe("shop.example");
  });
});

describe("wishlist contracts", () => {
  it("adds realtime entities and history actions without reservations", () => {
    expect(REALTIME_ENTITIES).toEqual(expect.arrayContaining(["wishlist", "wishlist_item"]));
    const wishActions = ACTIVITY_ACTIONS.filter((action) => /^(wish|wishlist)\./.test(action));
    expect(wishActions).toEqual([
      "wishlist.created",
      "wishlist.deleted",
      "wish.created",
      "wish.deleted",
      "wish.received",
    ]);
  });
});
