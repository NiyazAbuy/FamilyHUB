import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { createWishSchema } from "@/lib/wishlist";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createWish } from "@/server/services/wishlists.service";

const paramsSchema = z.object({ wishlistId: uuidSchema });

export const POST = withApiHandler<{ wishlistId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { wishlistId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createWishSchema);
  return apiSuccess(await createWish(getDb(), user.id, wishlistId, input), { status: 201 });
});
