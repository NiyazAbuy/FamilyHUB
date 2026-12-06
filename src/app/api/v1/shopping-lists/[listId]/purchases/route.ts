import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getUnrecordedPurchases } from "@/server/services/purchases.service";

const paramsSchema = z.object({ listId: uuidSchema });

// Bought items of the list not yet recorded as an expense.
export const GET = withApiHandler<{ listId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getUnrecordedPurchases(getDb(), user.id, listId));
});
