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
import { recordPurchase, recordPurchaseSchema } from "@/server/services/purchases.service";

const paramsSchema = z.object({ listId: uuidSchema });

// «Записать покупку»: one expense for the bought, unrecorded items. Requires
// Idempotency-Key; a retry returns the same expense.
export const POST = withApiHandler<{ listId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const input = await parseJsonBody(request, recordPurchaseSchema);
  return apiSuccess(await recordPurchase(getDb(), user.id, listId, input, key), { status: 201 });
});
