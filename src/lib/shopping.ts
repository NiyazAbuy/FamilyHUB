import { z } from "zod";

// Shared by the server and the browser (no server-only imports here).

// Unit codes stored in the database; the UI shows localized names (`Shopping.units`).
export const UNIT_CODES = ["pcs", "kg", "g", "l", "ml", "pack"] as const;
export type UnitCode = (typeof UNIT_CODES)[number];

export const SHOPPING_LIST_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type ShoppingListStatus = (typeof SHOPPING_LIST_STATUSES)[number];

export const SHOPPING_ITEM_STATUSES = ["ACTIVE", "PURCHASED", "CANCELLED"] as const;
export type ShoppingItemStatus = (typeof SHOPPING_ITEM_STATUSES)[number];

export const ITEM_NAME_MAX = 200;
export const NOTE_MAX = 1000;
export const LIST_TITLE_MAX = 100;
export const CATEGORY_NAME_MAX = 60;

// Lower-cased, trimmed, whitespace-collapsed; "ё" folded to "е" so that
// «Свёкла» and «Свекла» are treated as the same product.
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase().replaceAll("ё", "е");
}

// Quantities travel as decimal strings to avoid floating-point errors and map
// to NUMERIC(12,3). Accepts a comma as the decimal separator (Russian input).
export const quantitySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim().replace(",", "."))
  .pipe(
    z
      .string()
      .regex(/^\d{1,9}(\.\d{1,3})?$/, "invalid_quantity")
      .refine((value) => Number(value) > 0, "quantity_not_positive"),
  )
  .transform((value) => normalizeDecimal(value));

// "1.500" → "1.5", "2.000" → "2", "0010" → "10".
export function normalizeDecimal(value: string): string {
  const [whole = "0", fraction = ""] = value.split(".");
  const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
  const trimmedFraction = fraction.replace(/0+$/, "");
  return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
}

export const unitSchema = z.enum(UNIT_CODES);
