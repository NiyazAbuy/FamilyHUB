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
import { stockIn, stockInSchema } from "@/server/services/inventory.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Requires Idempotency-Key. Creates a lot (optionally from a purchased item).
export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const input = await parseJsonBody(request, stockInSchema);
  const result = await stockIn(getDb(), user.id, familyId, input, key);
  return apiSuccess(result, { status: result.replayed ? 200 : 201 });
});
