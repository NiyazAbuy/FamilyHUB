import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { expiringQuerySchema, getExpiringLots } from "@/server/services/inventory.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const { days } = parseSearchParams(request, expiringQuerySchema);
  return apiSuccess(await getExpiringLots(getDb(), user.id, familyId, days));
});
