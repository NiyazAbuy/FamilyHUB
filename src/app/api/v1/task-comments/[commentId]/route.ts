import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { changeComment, removeComment, commentSchema } from "@/server/services/tasks.service";

type Params = { commentId: string };
const paramsSchema = z.object({ commentId: uuidSchema });

// Only the author can edit or delete a comment (403 otherwise).
export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { commentId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, commentSchema);
  return apiSuccess(await changeComment(getDb(), user.id, commentId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { commentId } = await parseRouteParams(params, paramsSchema);
  await removeComment(getDb(), user.id, commentId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
