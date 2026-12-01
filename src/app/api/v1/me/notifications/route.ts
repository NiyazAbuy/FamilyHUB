import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getNotifications } from "@/server/services/notifications.service";

// The current user's in-app notifications (latest 100) and unread count.
export const GET = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await getNotifications(getDb(), user.id));
});
