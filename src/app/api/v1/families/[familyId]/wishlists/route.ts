import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { personListSchema } from "@/lib/wishlist";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createPersonWishlist, getWishlists } from "@/server/services/wishlists.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Members (the caller first) and lists kept for people without an account.
export const GET = withApiHandler<{ familyId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getWishlists(getDb(), user.id, familyId));
});

// A list for someone without an account, such as a child.
export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, personListSchema);
  return apiSuccess(await createPersonWishlist(getDb(), user.id, familyId, input), {
    status: 201,
  });
});
