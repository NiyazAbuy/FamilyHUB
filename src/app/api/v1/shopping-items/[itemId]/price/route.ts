import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { purchasePriceSchema, setPurchasePrice } from "@/server/services/purchases.service";

const paramsSchema = z.object({ itemId: uuidSchema });

// The price paid for a bought item (`null` clears it). Never creates an expense.
export const PUT = withApiHandler<{ itemId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, purchasePriceSchema);
  return apiSuccess(await setPurchasePrice(getDb(), user.id, itemId, input));
});
