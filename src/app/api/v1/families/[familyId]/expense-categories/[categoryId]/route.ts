import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { categorySchema, removeCategory, renameCategory } from "@/server/services/finance.service";

type Params = { familyId: string; categoryId: string };
const paramsSchema = z.object({ familyId: uuidSchema, categoryId: uuidSchema });
const noContent = () =>
  new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId, categoryId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, categorySchema);
  await renameCategory(getDb(), user.id, familyId, categoryId, input);
  return noContent();
});

// Expenses keep the deleted category's name; its budget is removed.
export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId, categoryId } = await parseRouteParams(params, paramsSchema);
  await removeCategory(getDb(), user.id, familyId, categoryId);
  return noContent();
});
