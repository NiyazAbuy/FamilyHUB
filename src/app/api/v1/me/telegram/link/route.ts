import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createTelegramLink } from "@/server/services/channels.service";

// A one-time t.me deep link that connects the bot to this account.
export const POST = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await createTelegramLink(getDb(), user.id), { status: 201 });
});
