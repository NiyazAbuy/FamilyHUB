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
import { addShoppingItem, createItemSchema } from "@/server/services/shopping.service";

const paramsSchema = z.object({ listId: uuidSchema });

// An optional Idempotency-Key makes retries safe: a repeated request returns
// the item created the first time (200) instead of a duplicate (201).
export const POST = withApiHandler<{ listId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request);
  const input = await parseJsonBody(request, createItemSchema);
  const result = await addShoppingItem(getDb(), user.id, listId, input, key);
  return apiSuccess(result.item, { status: result.created ? 201 : 200 });
});
