import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeProduct,
  removeProduct,
  updateProductSchema,
} from "@/server/services/catalog.service";

type Params = { productId: string };
const paramsSchema = z.object({ productId: uuidSchema });

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { productId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateProductSchema);
  return apiSuccess(await changeProduct(getDb(), user.id, productId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { productId } = await parseRouteParams(params, paramsSchema);
  await removeProduct(getDb(), user.id, productId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
