import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  readIdempotencyKey,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createExpense, createExpenseSchema } from "@/server/services/finance.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Manual expense entry; an optional Idempotency-Key makes retries safe.
export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createExpenseSchema);
  const result = await createExpense(
    getDb(),
    user.id,
    familyId,
    input,
    readIdempotencyKey(request),
  );
  return apiSuccess(result, { status: result.created ? 201 : 200 });
});
