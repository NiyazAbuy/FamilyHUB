import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  changeSettings,
  getSettings,
  updateSettingsSchema,
} from "@/server/services/settings.service";

export const GET = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await getSettings(getDb(), user.id));
});

export const PATCH = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const patch = await parseJsonBody(request, updateSettingsSchema);
  return apiSuccess(await changeSettings(getDb(), user.id, patch));
});
