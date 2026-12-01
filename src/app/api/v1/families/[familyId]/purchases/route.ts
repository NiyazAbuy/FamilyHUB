import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getPurchaseHistory, historyQuerySchema } from "@/server/services/shopping.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const { before } = parseSearchParams(request, historyQuerySchema);
  const page = await getPurchaseHistory(getDb(), user.id, familyId, before);
  return apiSuccess(page.entries, { meta: { nextCursor: page.nextCursor } });
});
