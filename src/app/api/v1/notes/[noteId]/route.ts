import { NextResponse } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { changeNote, getNote, removeNote, updateNoteSchema } from "@/server/services/notes.service";

type Params = { noteId: string };
const paramsSchema = z.object({ noteId: uuidSchema });

// Another member's private note returns 404, like an unknown one.
export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { noteId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getNote(getDb(), user.id, noteId));
});

export const PATCH = withApiHandler<Params>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { noteId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, updateNoteSchema);
  return apiSuccess(await changeNote(getDb(), user.id, noteId, input));
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { noteId } = await parseRouteParams(params, paramsSchema);
  await removeNote(getDb(), user.id, noteId);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
