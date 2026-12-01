import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { setTaskAssignees, assigneesSchema } from "@/server/services/tasks.service";

const paramsSchema = z.object({ taskId: uuidSchema });

// Replaces the set of assignees; new assignees must be active family members.
export const PUT = withApiHandler<{ taskId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, assigneesSchema);
  return apiSuccess(await setTaskAssignees(getDb(), user.id, taskId, input));
});
