import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeShoppingList,
  getShoppingList,
  removeShoppingList,
  updateListSchema,
} from "@/server/services/shopping.service";

type Params = { listId: string };
const paramsSchema = z.object({ listId: uuidSchema });

export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getShoppingList(getDb(), user.id, listId));
});

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateListSchema);
  return apiSuccess(await changeShoppingList(getDb(), user.id, listId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { listId } = await parseRouteParams(params, paramsSchema);
  await removeShoppingList(getDb(), user.id, listId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
