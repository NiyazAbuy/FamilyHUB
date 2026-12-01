import { z } from "zod";

import { ACTIVE_FAMILY_COOKIE, baseCookieOptions } from "@/lib/auth-cookies";
import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isSecureOrigin } from "@/server/env";
import { getFamily } from "@/server/services/families.service";

const bodySchema = z.object({ familyId: uuidSchema });

// Remembers the selected family. The cookie is only a preference: membership
// is verified here and again on every family-scoped request.
export const PUT = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const { familyId } = await parseJsonBody(request, bodySchema);
  const family = await getFamily(getDb(), user.id, familyId);

  const response = apiSuccess(family);
  response.cookies.set(ACTIVE_FAMILY_COOKIE, family.id, {
    ...baseCookieOptions(isSecureOrigin()),
    maxAge: 365 * 24 * 60 * 60,
  });
  return response;
});
