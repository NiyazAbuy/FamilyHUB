import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { addChecklistItem, createChecklistItemSchema } from "@/server/services/tasks.service";

const paramsSchema = z.object({ taskId: uuidSchema });

// Appends a checklist item.
export const POST = withApiHandler<{ taskId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createChecklistItemSchema);
  return apiSuccess(await addChecklistItem(getDb(), user.id, taskId, input), { status: 201 });
});
