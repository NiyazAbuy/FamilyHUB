import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getProfile } from "@/server/services/auth.service";

export const GET = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await getProfile(getDb(), user));
});
