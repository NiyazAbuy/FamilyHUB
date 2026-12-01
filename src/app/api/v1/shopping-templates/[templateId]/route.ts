import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeTemplateName,
  getTemplate,
  removeTemplate,
  renameTemplateSchema,
} from "@/server/services/templates.service";

type Params = { templateId: string };
const paramsSchema = z.object({ templateId: uuidSchema });

export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { templateId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getTemplate(getDb(), user.id, templateId));
});

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { templateId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, renameTemplateSchema);
  return apiSuccess(await changeTemplateName(getDb(), user.id, templateId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { templateId } = await parseRouteParams(params, paramsSchema);
  await removeTemplate(getDb(), user.id, templateId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
