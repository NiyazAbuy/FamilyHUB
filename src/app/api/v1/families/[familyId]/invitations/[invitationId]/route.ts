import { NextResponse } from "next/server";
import { z } from "zod";

import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { cancelInvitation } from "@/server/services/invitations.service";

const paramsSchema = z.object({ familyId: uuidSchema, invitationId: uuidSchema });

export const DELETE = withApiHandler<{ familyId: string; invitationId: string }>(
  async (_request, { params, log }) => {
    const { user } = await requireAuth();
    const { familyId, invitationId } = await parseRouteParams(params, paramsSchema);
    await cancelInvitation(getDb(), user.id, familyId, invitationId);
    log.info({ userId: user.id, familyId, invitationId }, "invitation revoked");
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  },
);
