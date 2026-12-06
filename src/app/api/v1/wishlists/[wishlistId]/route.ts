import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { renameListSchema } from "@/lib/wishlist";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getWishlist, removeWishlist, renameWishlist } from "@/server/services/wishlists.service";

type Params = { wishlistId: string };
const paramsSchema = z.object({ wishlistId: uuidSchema });

// The owner of a member's list gets its wishes without reservations.
export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { wishlistId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getWishlist(getDb(), user.id, wishlistId));
});

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { wishlistId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, renameListSchema);
  return apiSuccess(await renameWishlist(getDb(), user.id, wishlistId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { wishlistId } = await parseRouteParams(params, paramsSchema);
  await removeWishlist(getDb(), user.id, wishlistId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
