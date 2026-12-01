import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  parseSearchParams,
  readIdempotencyKey,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createTask,
  createTaskSchema,
  getTasks,
  taskQuerySchema,
} from "@/server/services/tasks.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const query = parseSearchParams(request, taskQuerySchema);
  return apiSuccess(await getTasks(getDb(), user.id, familyId, query));
});

// An optional Idempotency-Key makes a retried create return the same task.
export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createTaskSchema);
  const key = readIdempotencyKey(request);
  const result = await createTask(getDb(), user.id, familyId, input, key);
  return apiSuccess(result, { status: result.created ? 201 : 200 });
});
