import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { changeTask, getTask, removeTask, updateTaskSchema } from "@/server/services/tasks.service";

type Params = { taskId: string };
const paramsSchema = z.object({ taskId: uuidSchema });

export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getTask(getDb(), user.id, taskId));
});

// Version-checked update; a stale version returns 409 CONFLICT.
export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateTaskSchema);
  return apiSuccess(await changeTask(getDb(), user.id, taskId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  await removeTask(getDb(), user.id, taskId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
