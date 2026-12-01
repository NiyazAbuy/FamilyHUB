import { z } from "zod";

// Shared by the server and the browser (no server-only imports here).

export const EXPENSE_COMMENT_MAX = 1000;
export const CATEGORY_NAME_MAX = 60;
export const TREND_MONTHS = 6;

// Suggested categories offered for an empty family (owner decision В).
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Продукты",
  "Дом",
  "Транспорт",
  "Здоровье",
  "Дети",
  "Развлечения",
  "Одежда",
  "Прочее",
] as const;

// Amounts travel as decimal strings with at most 2 decimals and map to
// NUMERIC(14,2). Accepts a comma and spaces ("1 250,50").
export const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).replace(/[\s ]/g, "").replace(",", "."))
  .pipe(
    z
      .string()
      .regex(/^\d{1,12}(\.\d{1,2})?$/, "invalid_amount")
      .refine((value) => Number(value) > 0, "amount_not_positive"),
  )
  .transform((value) => fromCents(toCents(value)));

// Exact arithmetic on integer kopecks (BigInt), never floats.
export function toCents(value: string): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = value.replace("-", "").split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  return negative ? -cents : cents;
}

export function fromCents(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  // "1000.30" → "1000.3", "5.00" → "5" (same convention as quantities).
  const fraction = (absolute % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${absolute / 100n}${fraction ? `.${fraction}` : ""}`;
}

export function sumMoney(values: string[]): string {
  return fromCents(values.reduce((sum, value) => sum + toCents(value), 0n));
}

// Share of `part` in `whole` as a whole percentage (0 when `whole` is zero).
export function percentOf(part: string, whole: string): number {
  const total = toCents(whole);
  if (total === 0n) return 0;
  return Number((toCents(part) * 100n) / total);
}

// "2026-12" → first and last day of the month.
export function monthRange(month: string): { from: string; to: string } {
  const [year = 0, monthIndex = 1] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function addMonths(month: string, count: number): string {
  const [year = 0, monthIndex = 1] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + count, 1));
  return date.toISOString().slice(0, 7);
}
