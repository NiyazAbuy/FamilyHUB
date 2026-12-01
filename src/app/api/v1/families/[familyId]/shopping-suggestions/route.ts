import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getItemSuggestions, suggestionQuerySchema } from "@/server/services/shopping.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const { query } = parseSearchParams(request, suggestionQuerySchema);
  return apiSuccess(await getItemSuggestions(getDb(), user.id, familyId, query));
});
