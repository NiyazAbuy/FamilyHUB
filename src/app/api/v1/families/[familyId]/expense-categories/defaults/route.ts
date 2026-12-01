import { NextResponse } from "next/server";
import { z } from "zod";

import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { addDefaultCategories } from "@/server/services/finance.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Adds the suggested categories the family does not have yet.
export const POST = withApiHandler<{ familyId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  await addDefaultCategories(getDb(), user.id, familyId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
