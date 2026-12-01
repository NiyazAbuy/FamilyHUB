import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createReminder,
  createReminderSchema,
  getReminders,
} from "@/server/services/reminders.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// The current user's own reminders in this family.
export const GET = withApiHandler<{ familyId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getReminders(getDb(), user.id, familyId));
});

export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createReminderSchema);
  return apiSuccess(await createReminder(getDb(), user.id, familyId, input), { status: 201 });
});
