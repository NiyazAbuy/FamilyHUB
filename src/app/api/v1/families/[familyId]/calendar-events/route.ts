import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import {
  parseJsonBody,
  parseRouteParams,
  parseSearchParams,
  uuidSchema,
} from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createEvent,
  createEventSchema,
  eventRangeSchema,
  getEvents,
} from "@/server/services/events.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Occurrences in [from, to] (dates in the family's time zone, at most 62 days).
export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const range = parseSearchParams(request, eventRangeSchema);
  return apiSuccess(await getEvents(getDb(), user.id, familyId, range));
});

export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createEventSchema);
  return apiSuccess(await createEvent(getDb(), user.id, familyId, input), { status: 201 });
});
