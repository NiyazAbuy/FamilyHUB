import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { restoreShoppingItem } from "@/server/services/shopping.service";

const paramsSchema = z.object({ itemId: uuidSchema });

// Returns a purchased or cancelled item to the list (undo). Idempotent.
export const POST = withApiHandler<{ itemId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await restoreShoppingItem(getDb(), user.id, itemId));
});
