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

// Unit words people type after a quantity: «молоко 2 л», «сыр 300 г», «яйца 10 шт».
const UNIT_WORDS: ReadonlyArray<[RegExp, UnitCode]> = [
  [/^(шт|штук[аи]?|штуки)$/, "pcs"],
  [/^(кг|кило|килограмм(а|ов)?)$/, "kg"],
  [/^(г|гр|грамм(а|ов)?)$/, "g"],
  [/^(мл|миллилитр(а|ов)?)$/, "ml"],
  [/^(л|литр(а|ов)?)$/, "l"],
  [/^(уп|упак|упаковк[аиу]|упаковок|пач|пачк[аиу]|пачек)$/, "pack"],
];

function unitOf(word: string): UnitCode | null {
  const normalized = word.toLowerCase().replace(/\.$/, "");
  return UNIT_WORDS.find(([pattern]) => pattern.test(normalized))?.[1] ?? null;
}

export type ShoppingEntry = { name: string; quantity: string | null; unit: UnitCode | null };

const NUMBER = String.raw`(\d{1,9}(?:[.,]\d{1,3})?)`;
const TRAILING = new RegExp(String.raw`^(.+?)\s+${NUMBER}\s*([\p{L}.]+)?$`, "u");
const LEADING = new RegExp(String.raw`^${NUMBER}\s*([\p{L}.]+)?\s+(.+)$`, "u");

// Splits one typed line into a name, a quantity and a unit: «молоко 2 л»,
// «2 л молока», «яйца 10». Text that does not fit stays the name as typed.
export function parseShoppingEntry(text: string): ShoppingEntry {
  const line = text.trim().replace(/\s+/g, " ");
  const plain: ShoppingEntry = { name: line, quantity: null, unit: null };

  const trailing = TRAILING.exec(line);
  if (trailing) {
    const [, name = "", number = "", word] = trailing;
    const unit = word ? unitOf(word) : null;
    // «Кола 0.5 Zero»: an unknown word after the number belongs to the name.
    if (!word || unit) return withQuantity(name, number, unit) ?? plain;
  }
  const leading = LEADING.exec(line);
  if (leading) {
    const [, number = "", word, rest = ""] = leading;
    const unit = word ? unitOf(word) : null;
    if (unit) return withQuantity(rest, number, unit) ?? plain;
    if (!word) return withQuantity(rest, number, null) ?? plain;
    return withQuantity(`${word} ${rest}`, number, null) ?? plain;
  }
  return plain;
}

function withQuantity(name: string, number: string, unit: UnitCode | null): ShoppingEntry | null {
  const quantity = quantitySchema.safeParse(number);
  if (!quantity.success || !name.trim()) return null;
  return { name: name.trim(), quantity: quantity.data, unit };
}

// The list «Покупки» opens on: the one the user looked at last. Not sensitive
// (a list ID of the user's own family), so it lives in a plain cookie that the
// server reads before rendering.
export const SHOPPING_LIST_COOKIE = "fh_shopping_list";

// «молоко 2 л, хлеб; яйца 10» → three entries. A comma between digits is a
// decimal separator («мука 1,5 кг»), not a list separator.
export function parseShoppingEntries(text: string): ShoppingEntry[] {
  return text
    .split(/\s*(?:[;\n]|(?<!\d),|,(?!\d))\s*/u)
    .map(parseShoppingEntry)
    .filter((entry) => entry.name !== "");
}
