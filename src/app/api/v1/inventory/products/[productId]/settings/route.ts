import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { minimumSchema, setMinimumStock } from "@/server/services/inventory.service";

const paramsSchema = z.object({ productId: uuidSchema });

export const PUT = withApiHandler<{ productId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { productId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, minimumSchema);
  await setMinimumStock(getDb(), user.id, productId, input);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
