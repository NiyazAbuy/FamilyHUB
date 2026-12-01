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
  createNote,
  createNoteSchema,
  getNotes,
  noteQuerySchema,
} from "@/server/services/notes.service";

const paramsSchema = z.object({ familyId: uuidSchema });

// Family notes and the caller's own private notes.
export const GET = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const query = parseSearchParams(request, noteQuerySchema);
  return apiSuccess(await getNotes(getDb(), user.id, familyId, query));
});

export const POST = withApiHandler<{ familyId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createNoteSchema);
  return apiSuccess(await createNote(getDb(), user.id, familyId, input), { status: 201 });
});
