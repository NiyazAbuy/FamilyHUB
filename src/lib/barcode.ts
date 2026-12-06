import { z } from "zod";

import { ITEM_NAME_MAX } from "./shopping";

// Shared by the server and the browser (no server-only imports here).

// EAN-8, EAN-13, UPC-A/E and ITF-14 are 6–14 digits. Scanners return the
// digits only; manual input strips spaces before validation.
export const barcodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6,14}$/, "invalid_barcode");

export function isBarcode(value: string): boolean {
  return barcodeSchema.safeParse(value).success;
}

const offProductSchema = z.object({
  status: z.literal(1),
  product: z.object({
    product_name_ru: z.string().optional(),
    product_name: z.string().optional(),
    brands: z.string().optional(),
    quantity: z.string().optional(),
  }),
});

const collapse = (value: string) => value.replace(/\s+/g, " ").trim();

// A product name from an Open Food Facts answer: the Russian name when there
// is one, then the first brand (unless the name already has it) and the pack
// size. Null when the product is unknown or the answer is not what we expect.
export function parseOpenFoodFacts(body: unknown): string | null {
  const parsed = offProductSchema.safeParse(body);
  if (!parsed.success) return null;
  const { product } = parsed.data;
  const base = collapse(product.product_name_ru ?? "") || collapse(product.product_name ?? "");
  if (!base) return null;

  const parts = [base];
  const brand = collapse(product.brands?.split(",")[0] ?? "");
  if (brand && !base.toLowerCase().includes(brand.toLowerCase())) parts.push(brand);
  const quantity = collapse(product.quantity ?? "");
  if (quantity && !base.toLowerCase().includes(quantity.toLowerCase())) parts.push(quantity);
  return parts.join(" ").slice(0, ITEM_NAME_MAX);
}
