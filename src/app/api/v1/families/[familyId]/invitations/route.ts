import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createFamilyInvitation,
  createInvitationSchema,
  getPendingInvitations,
} from "@/server/services/invitations.service";

const paramsSchema = z.object({ familyId: uuidSchema });

export const GET = withApiHandler<{ familyId: string }>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  return apiSuccess(await getPendingInvitations(getDb(), user.id, familyId));
});

// The raw token and link are returned only in this response, to the inviter.
export const POST = withApiHandler<{ familyId: string }>(async (request, { params, log }) => {
  const { user } = await requireAuth();
  const { familyId } = await parseRouteParams(params, paramsSchema);
  const input = await parseJsonBody(request, createInvitationSchema);
  const result = await createFamilyInvitation(getDb(), user.id, familyId, input);
  log.info({ userId: user.id, familyId, invitationId: result.invitation.id }, "invitation created");
  return apiSuccess(result, { status: 201 });
});
