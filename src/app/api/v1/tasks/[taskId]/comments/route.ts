import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { addComment, commentSchema } from "@/server/services/tasks.service";

const paramsSchema = z.object({ taskId: uuidSchema });

// Adds a comment by the current user.
export const POST = withApiHandler<{ taskId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { taskId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, commentSchema);
  return apiSuccess(await addComment(getDb(), user.id, taskId, input), { status: 201 });
});
