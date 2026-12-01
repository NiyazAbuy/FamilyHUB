import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, readIdempotencyKey, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { purchaseShoppingItem } from "@/server/services/shopping.service";

const paramsSchema = z.object({ itemId: uuidSchema });

// Requires Idempotency-Key. Never creates an expense.
export const POST = withApiHandler<{ itemId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const result = await purchaseShoppingItem(getDb(), user.id, itemId, key);
  return apiSuccess(result.item, { meta: { alreadyPurchased: result.alreadyPurchased } });
});
