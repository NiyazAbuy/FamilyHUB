import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  getWishImage,
  processWishImage,
  removeWishImage,
  setWishImage,
} from "@/server/services/wishlist-images.service";
import {
  createWish,
  getWishlist,
  openMemberWishlist,
  removeWish,
} from "@/server/services/wishlists.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
}

// A phone-sized photo with a location in its EXIF data.
function phonePhoto(width = 4000, height = 3000) {
  return sharp({ create: { width, height, channels: 3, background: { r: 180, g: 90, b: 40 } } })
    .jpeg({ quality: 90 })
    .withExif({
      IFD0: { Copyright: "Family" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "55/1 45/1 0/1" },
    })
    .toBuffer();
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "bob");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  const outsider = await createTestUser(db, "outsider");
  const list = await openMemberWishlist(db, anna.id, family.id, anna.id);
  const wish = await createWish(db, anna.id, list.id, {
    title: "Велосипед",
    price: null,
    url: null,
    comment: null,
  });
  return { anna, bob, outsider, list, wish };
}

describe("processWishImage", () => {
  it("shrinks a phone photo to WebP and drops its metadata", async () => {
    const input = await phonePhoto();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const result = await processWishImage(input);

    const full = await sharp(result.full).metadata();
    const thumb = await sharp(result.thumb).metadata();
    expect(full).toMatchObject({ format: "webp", width: 1280, height: 960 });
    expect(thumb).toMatchObject({ format: "webp", width: 480, height: 360 });
    expect(full.exif).toBeUndefined();
    expect(thumb.exif).toBeUndefined();
    expect(result).toMatchObject({ width: 1280, height: 960 });
  });

  it("keeps a small photo at its size", async () => {
    const result = await processWishImage(await phonePhoto(300, 400));
    expect(await sharp(result.full).metadata()).toMatchObject({ width: 300, height: 400 });
  });

  it("rejects bytes that are not a photo", async () => {
    await expectAppError(
      processWishImage(Buffer.from("not an image at all")),
      "VALIDATION_ERROR",
      "UNSUPPORTED_IMAGE",
    );
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    );
    await expectAppError(processWishImage(svg), "VALIDATION_ERROR", "UNSUPPORTED_IMAGE");
    const gif = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#000" },
    })
      .gif()
      .toBuffer();
    await expectAppError(processWishImage(gif), "VALIDATION_ERROR", "UNSUPPORTED_IMAGE");
  });
});

describe("wish photos", () => {
  it("store a photo, show it on the wish and replace it", async () => {
    const { anna, bob, list, wish } = await setup();

    const first = await setWishImage(db, anna.id, wish.id, await phonePhoto());
    const view = await getWishlist(db, bob.id, list.id);
    expect(view.items[0]).toMatchObject({
      thumbUrl: `/api/v1/wishlist-items/${wish.id}/image?size=thumb&v=${first.imageId}`,
      imageUrl: `/api/v1/wishlist-items/${wish.id}/image?size=full&v=${first.imageId}`,
      imageWidth: 1280,
      imageHeight: 960,
    });

    const thumb = await getWishImage(db, bob.id, wish.id, "thumb");
    expect(thumb.imageId).toBe(first.imageId);
    expect(await sharp(thumb.bytes).metadata()).toMatchObject({ format: "webp", width: 480 });

    const second = await setWishImage(db, anna.id, wish.id, await phonePhoto(800, 800));
    expect(second.imageId).not.toBe(first.imageId);
    expect((await getWishImage(db, anna.id, wish.id, "full")).imageId).toBe(second.imageId);
  });

  it("let only those who may edit the wish change its photo", async () => {
    const { bob, wish } = await setup();
    await expectAppError(
      setWishImage(db, bob.id, wish.id, await phonePhoto(100, 100)),
      "FORBIDDEN",
    );
    await expectAppError(removeWishImage(db, bob.id, wish.id), "FORBIDDEN");
  });

  it("hide photos from other families", async () => {
    const { anna, outsider, wish } = await setup();
    await setWishImage(db, anna.id, wish.id, await phonePhoto(100, 100));
    await expectAppError(getWishImage(db, outsider.id, wish.id, "full"), "NOT_FOUND");
    await expectAppError(
      setWishImage(db, outsider.id, wish.id, await phonePhoto(100, 100)),
      "NOT_FOUND",
    );
  });

  it("remove the photo with the wish or on request", async () => {
    const { anna, list, wish } = await setup();
    await setWishImage(db, anna.id, wish.id, await phonePhoto(100, 100));
    await removeWishImage(db, anna.id, wish.id);
    expect((await getWishlist(db, anna.id, list.id)).items[0]!.imageUrl).toBeNull();
    await expectAppError(getWishImage(db, anna.id, wish.id, "thumb"), "NOT_FOUND");

    await setWishImage(db, anna.id, wish.id, await phonePhoto(100, 100));
    await removeWish(db, anna.id, wish.id);
    await expectAppError(getWishImage(db, anna.id, wish.id, "thumb"), "NOT_FOUND");
  });
});
