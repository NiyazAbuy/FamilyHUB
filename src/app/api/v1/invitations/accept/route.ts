import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { enforceRateLimit, RATE_LIMITS } from "@/server/api/rate-limit";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  acceptFamilyInvitation,
  acceptInvitationSchema,
} from "@/server/services/invitations.service";

export const POST = withApiHandler(async (request, { log }) => {
  const { user } = await requireAuth();
  enforceRateLimit(RATE_LIMITS.invitationAccept, user.id);
  const { token } = await parseJsonBody(request, acceptInvitationSchema);
  const result = await acceptFamilyInvitation(getDb(), user.id, token);
  if (!result.alreadyMember) {
    log.info({ userId: user.id, familyId: result.familyId }, "invitation accepted");
  }
  return apiSuccess(result);
});
