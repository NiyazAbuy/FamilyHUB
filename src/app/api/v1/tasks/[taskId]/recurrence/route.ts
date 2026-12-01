import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { setTaskRecurrence, recurrenceSchema } from "@/server/services/tasks.service";

const paramsSchema = z.object({ taskId: uuidSchema });

// Sets, changes or stops (`null`) the task's recurrence rule.
export const PUT = withApiHandler<{ taskId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, recurrenceSchema);
  return apiSuccess(await setTaskRecurrence(getDb(), user.id, taskId, input));
});
