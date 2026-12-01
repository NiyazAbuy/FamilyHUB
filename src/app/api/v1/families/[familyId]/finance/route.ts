import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, parseSearchParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { financeQuerySchema, getFinanceSummary } from "@/server/services/finance.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Month summary: totals, categories with budgets, payers, 6-month trend, expenses.
export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const query = parseSearchParams(request, financeQuerySchema);
  return apiSuccess(await getFinanceSummary(getDb(), user.id, familyId, query));
});
