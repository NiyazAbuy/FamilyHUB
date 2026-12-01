import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getChannelStatus } from "@/server/services/channels.service";

// Telegram and Web Push status of the current user.
export const GET = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await getChannelStatus(getDb(), user.id));
});
