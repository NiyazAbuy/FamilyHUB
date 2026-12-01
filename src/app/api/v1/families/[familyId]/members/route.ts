import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getMembers(getDb(), user.id, familyId));
});
