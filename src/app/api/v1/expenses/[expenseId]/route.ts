import { NextResponse } from "next/server";
import { z } from "zod";

import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeExpense,
  removeExpense,
  updateExpenseSchema,
} from "@/server/services/finance.service";

type Params = { expenseId: string };
const paramsSchema = z.object({ expenseId: uuidSchema });
const noContent = () =>
  new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

// Version-checked; a stale version returns 409.
export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { expenseId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateExpenseSchema);
  await changeExpense(getDb(), user.id, expenseId, input);
  return noContent();
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { expenseId } = await parseRouteParams(params, paramsSchema);
  await removeExpense(getDb(), user.id, expenseId);
  return noContent();
});
