import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { budgetSchema, setBudget } from "@/server/services/finance.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// `{ categoryId | null, amount | null }`: sets or removes a monthly budget.
export const PUT = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, budgetSchema);
  await setBudget(getDb(), user.id, familyId, input);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
