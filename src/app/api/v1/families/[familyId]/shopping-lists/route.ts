import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  parseSearchParams,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createListSchema,
  createShoppingList,
  getShoppingLists,
  listQuerySchema,
} from "@/server/services/shopping.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const { status } = parseSearchParams(request, listQuerySchema);
  return apiSuccess(await getShoppingLists(getDb(), user.id, familyId, status));
});

export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createListSchema);
  return apiSuccess(await createShoppingList(getDb(), user.id, familyId, input), { status: 201 });
});
