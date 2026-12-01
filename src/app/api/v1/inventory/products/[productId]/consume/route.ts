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
import { consumeSchema, consumeStock } from "@/server/services/inventory.service";

const paramsSchema = z.object({ productId: uuidSchema });

// Requires Idempotency-Key. FIFO by default; `lotId` picks a specific lot.
export const POST = withApiHandler<{ productId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { productId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const input = await parseJsonBody(request, consumeSchema);
  return apiSuccess(await consumeStock(getDb(), user.id, productId, input, key));
});
