import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { activityQuerySchema, getActivity } from "@/server/services/activity.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Read-only family history (no write endpoints exist).
export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const query = parseSearchParams(request, activityQuerySchema);
  return apiSuccess(await getActivity(getDb(), user.id, familyId, query));
});
