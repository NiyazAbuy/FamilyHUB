import { z } from "zod";

import { moneySchema } from "./finance";

// Shared by the server and the browser (no server-only imports here).

export const WISH_TITLE_MAX = 200;
export const WISH_COMMENT_MAX = 1000;
export const WISH_URL_MAX = 2000;
export const PERSON_NAME_MAX = 60;
// Upload limit for one photo; the phone downsizes to WISH_IMAGE_UPLOAD_PX first.
export const WISH_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const WISH_IMAGE_UPLOAD_PX = 1600;
export const WISH_IMAGE_FULL_PX = 1280;
export const WISH_IMAGE_THUMB_PX = 480;
export const WISH_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const WISH_STATUSES = ["ACTIVE", "RECEIVED"] as const;

// A shop link as people type it: «ozon.ru/t/abc» becomes «https://ozon.ru/t/abc».
// Only http and https links are kept.
export const wishUrlSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) => (/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`))
  .pipe(
    z
      .string()
      .max(WISH_URL_MAX)
      .refine((value) => {
        if (!URL.canParse(value)) return false;
        const url = new URL(value);
        return (
          (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".")
        );
      }, "invalid_url"),
  );

// Empty optional fields in a form mean "not set".
function blankToNull(value: unknown) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

const optionalField = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blankToNull, schema.nullable());

// The price column is NUMERIC(12,2): at most 10 digits before the point.
const wishPriceSchema = moneySchema.refine(
  (value) => (value.split(".")[0] ?? "").length <= 10,
  "price_too_large",
);

const wishFields = {
  title: z.string().trim().min(1).max(WISH_TITLE_MAX),
  price: optionalField(wishPriceSchema),
  url: optionalField(wishUrlSchema),
  comment: optionalField(z.string().trim().max(WISH_COMMENT_MAX)),
};

export const createWishSchema = z
  .object({
    title: wishFields.title,
    price: wishFields.price.default(null),
    url: wishFields.url.default(null),
    comment: wishFields.comment.default(null),
  })
  .strict();

export const updateWishSchema = z
  .object({
    version: z.number().int().positive(),
    title: wishFields.title.optional(),
    price: wishFields.price.optional(),
    url: wishFields.url.optional(),
    comment: wishFields.comment.optional(),
    status: z.enum(WISH_STATUSES).optional(),
  })
  .strict();

export const personListSchema = z
  .object({ personName: z.string().trim().min(1).max(PERSON_NAME_MAX) })
  .strict();

export const renameListSchema = personListSchema.extend({
  version: z.number().int().positive(),
});

// The shop's name for «Где купить»: «https://www.ozon.ru/t/abc» → «ozon.ru».
export function urlHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}
