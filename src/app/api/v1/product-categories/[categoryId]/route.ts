import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeCategory,
  removeCategory,
  updateCategorySchema,
} from "@/server/services/catalog.service";

type Params = { categoryId: string };
const paramsSchema = z.object({ categoryId: uuidSchema });

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { categoryId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateCategorySchema);
  return apiSuccess(await changeCategory(getDb(), user.id, categoryId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { categoryId } = await parseRouteParams(params, paramsSchema);
  await removeCategory(getDb(), user.id, categoryId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
