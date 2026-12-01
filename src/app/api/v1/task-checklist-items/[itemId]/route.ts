import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeChecklistItem,
  removeChecklistItem,
  updateChecklistItemSchema,
} from "@/server/services/tasks.service";

type Params = { itemId: string };
const paramsSchema = z.object({ itemId: uuidSchema });

// Any member who can see the task can tick, rename or remove its items.
export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateChecklistItemSchema);
  return apiSuccess(await changeChecklistItem(getDb(), user.id, itemId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  await removeChecklistItem(getDb(), user.id, itemId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
