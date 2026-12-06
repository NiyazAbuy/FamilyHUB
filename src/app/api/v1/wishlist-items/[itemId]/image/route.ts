import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { readLimitedBody } from "@/lib/validation/binary";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { WISH_IMAGE_MAX_BYTES, WISH_IMAGE_TYPES } from "@/lib/wishlist";
import { withApiHandler } from "@/server/api/handler";
import { enforceRateLimit, RATE_LIMITS } from "@/server/api/rate-limit";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  getWishImage,
  removeWishImage,
  setWishImage,
} from "@/server/services/wishlist-images.service";

type Params = { itemId: string };
const paramsSchema = z.object({ itemId: uuidSchema });
const querySchema = z.object({
  size: z.enum(["thumb", "full"]).default("full"),
  // The image id in the URL changes with every new photo (cache busting).
  v: z.string().max(64).optional(),
});

// Served only to members of the wish's family; the URL is versioned, so the
// browser may keep it for a long time, privately.
export const GET = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  const { size } = parseSearchParams(request, querySchema);
  const image = await getWishImage(getDb(), user.id, itemId, size);
  return new NextResponse(new Uint8Array(image.bytes), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Length": String(image.bytes.length),
    },
  });
});

// Raw image body (JPEG, PNG or WebP, at most 5 MB).
export const PUT = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  enforceRateLimit(RATE_LIMITS.wishImageUpload, user.id);
  const body = await readLimitedBody(request, WISH_IMAGE_MAX_BYTES, WISH_IMAGE_TYPES);
  return apiSuccess(await setWishImage(getDb(), user.id, itemId, body));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  await removeWishImage(getDb(), user.id, itemId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
