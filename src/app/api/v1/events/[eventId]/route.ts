import { NextResponse } from "next/server";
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
  changeEvent,
  deleteEventQuerySchema,
  getEvent,
  occurrenceQuerySchema,
  removeEvent,
  updateEventSchema,
} from "@/server/services/events.service";

type Params = { eventId: string };
const paramsSchema = z.object({ eventId: uuidSchema });

// `?date=` selects an occurrence of a recurring series.
export const GET = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { eventId } = await parseRouteParams(params, paramsSchema);
  const { date } = parseSearchParams(request, occurrenceQuerySchema);
  return apiSuccess(await getEvent(getDb(), user.id, eventId, date));
});

// Recurring edits must name a scope: THIS_OCCURRENCE, THIS_AND_FUTURE or ALL.
export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { eventId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateEventSchema);
  return apiSuccess(await changeEvent(getDb(), user.id, eventId, input));
});

export const DELETE = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { eventId } = await parseRouteParams(params, paramsSchema);
  const query = parseSearchParams(request, deleteEventQuerySchema);
  await removeEvent(getDb(), user.id, eventId, query);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
