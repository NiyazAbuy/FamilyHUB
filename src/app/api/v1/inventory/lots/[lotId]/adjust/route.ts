import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  readIdempotencyKey,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { adjustLot, adjustSchema } from "@/server/services/inventory.service";

const paramsSchema = z.object({ lotId: uuidSchema });

// Requires Idempotency-Key. Sets the lot to the counted quantity.
export const POST = withApiHandler<{ lotId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { lotId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const input = await parseJsonBody(request, adjustSchema);
  return apiSuccess(await adjustLot(getDb(), user.id, lotId, input, key));
});
