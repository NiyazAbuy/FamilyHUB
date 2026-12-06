import "server-only";

import { eq } from "drizzle-orm";
import sharp from "sharp";

import { AppError } from "@/lib/errors/app-error";
import { WISH_IMAGE_FULL_PX, WISH_IMAGE_THUMB_PX } from "@/lib/wishlist";
import type { Database, DbExecutor } from "@/server/db/client";
import { wishlistItemImages, wishlistItems } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";

import { canEditWishlist, loadWishForMember } from "./wishlists.service";

// Photos of wishes: decoded and re-encoded by the server, so only real
// photos are stored, without metadata (EXIF location included), at a size
// that keeps the daily backups small (spec §7.4).

// One image at a time and no cache: the web container has 320 MB.
sharp.concurrency(1);
sharp.cache(false);

const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);
// About 40 megapixels: larger than any phone photo, far below a decompression bomb.
const MAX_INPUT_PIXELS = 40_000_000;

const unsupported = () =>
  new AppError("VALIDATION_ERROR", "Unsupported image", {
    details: [{ path: "image", code: "invalid_image", reason: "UNSUPPORTED_IMAGE" }],
  });

export async function processWishImage(
  input: Buffer,
): Promise<{ full: Buffer; thumb: Buffer; width: number; height: number }> {
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    // Not decodable as an image: reported to the user as an unsupported file.
    throw unsupported();
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) throw unsupported();

  const resized = (size: number) =>
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true });
  try {
    const full = await resized(WISH_IMAGE_FULL_PX)
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await resized(WISH_IMAGE_THUMB_PX).webp({ quality: 75 }).toBuffer();
    return { full: full.data, thumb, width: full.info.width, height: full.info.height };
  } catch {
    // A truncated or corrupt file fails while decoding.
    throw unsupported();
  }
}

async function notifyImage(
  db: DbExecutor,
  item: { id: string; familyId: string; wishlistId: string },
) {
  await notifyFamily(db, {
    familyId: item.familyId,
    entity: "wishlist_item",
    id: item.id,
    op: "updated",
    listId: item.wishlistId,
  });
}

export async function setWishImage(
  db: Database,
  userId: string,
  wishId: string,
  body: Buffer,
): Promise<{ imageId: string }> {
  // Membership and rights are checked before the (slow) image work.
  const { list } = await loadWishForMember(db, userId, wishId);
  if (!canEditWishlist(list, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
  const image = await processWishImage(body);

  return db.transaction(async (tx) => {
    const { item, list: current } = await loadWishForMember(tx, userId, wishId, true);
    if (!canEditWishlist(current, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
    const imageId = crypto.randomUUID();
    const values = {
      familyId: item.familyId,
      imageId,
      full: image.full,
      thumb: image.thumb,
      width: image.width,
      height: image.height,
      fullBytes: image.full.length,
      thumbBytes: image.thumb.length,
      createdBy: userId,
      createdAt: new Date(),
    };
    await tx
      .insert(wishlistItemImages)
      .values({ itemId: item.id, ...values })
      .onConflictDoUpdate({ target: wishlistItemImages.itemId, set: values });
    // A new photo counts as a change of the wish (other editors refetch).
    await tx
      .update(wishlistItems)
      .set({ updatedAt: new Date() })
      .where(eq(wishlistItems.id, item.id));
    await notifyImage(tx, item);
    return { imageId };
  });
}

export async function removeWishImage(db: Database, userId: string, wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { item, list } = await loadWishForMember(tx, userId, wishId, true);
    if (!canEditWishlist(list, userId)) throw new AppError("FORBIDDEN", "Not your wishlist");
    await tx.delete(wishlistItemImages).where(eq(wishlistItemImages.itemId, item.id));
    await notifyImage(tx, item);
  });
}

export async function getWishImage(
  db: DbExecutor,
  userId: string,
  wishId: string,
  size: "full" | "thumb",
): Promise<{ bytes: Buffer; imageId: string }> {
  await loadWishForMember(db, userId, wishId);
  const [row] = await db
    .select({
      imageId: wishlistItemImages.imageId,
      bytes: size === "full" ? wishlistItemImages.full : wishlistItemImages.thumb,
    })
    .from(wishlistItemImages)
    .where(eq(wishlistItemImages.itemId, wishId))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND", "Photo not found");
  return { bytes: row.bytes, imageId: row.imageId };
}
