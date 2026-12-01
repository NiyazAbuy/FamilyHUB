import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { changeLot, updateLotSchema } from "@/server/services/inventory.service";

const paramsSchema = z.object({ lotId: uuidSchema });

// Expiration date and note only; quantities change through operations.
export const PATCH = withApiHandler<{ lotId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { lotId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateLotSchema);
  return apiSuccess(await changeLot(getDb(), user.id, lotId, input));
});
