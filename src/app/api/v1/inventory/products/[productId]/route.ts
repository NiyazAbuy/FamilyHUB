import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getProductStock } from "@/server/services/inventory.service";

const paramsSchema = z.object({ productId: uuidSchema });

export const GET = withApiHandler<{ productId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { productId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getProductStock(getDb(), user.id, productId));
});
