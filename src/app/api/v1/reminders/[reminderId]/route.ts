import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeReminder,
  removeReminder,
  updateReminderSchema,
} from "@/server/services/reminders.service";

type Params = { reminderId: string };
const paramsSchema = z.object({ reminderId: uuidSchema });

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { reminderId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateReminderSchema);
  return apiSuccess(await changeReminder(getDb(), user.id, reminderId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { reminderId } = await parseRouteParams(params, paramsSchema);
  await removeReminder(getDb(), user.id, reminderId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
