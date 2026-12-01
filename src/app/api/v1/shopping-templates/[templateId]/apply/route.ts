import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  readIdempotencyKey,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { applyTemplate, applyTemplateSchema } from "@/server/services/templates.service";

const paramsSchema = z.object({ templateId: uuidSchema });

// Requires Idempotency-Key: a retried request adds no items twice.
export const POST = withApiHandler<{ templateId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { templateId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  const input = await parseJsonBody(request, applyTemplateSchema);
  return apiSuccess(await applyTemplate(getDb(), user.id, templateId, input, key));
});
