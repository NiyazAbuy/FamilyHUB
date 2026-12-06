import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { openMemberWishlist } from "@/server/services/wishlists.service";

type Params = { familyId: string; userId: string };
const paramsSchema = z.object({ familyId: uuidSchema, userId: uuidSchema });

// Returns the member's list, creating it on first use.
export const POST = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId, userId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await openMemberWishlist(getDb(), user.id, familyId, userId));
});
