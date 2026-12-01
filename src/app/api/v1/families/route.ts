import { apiSuccess } from "@/lib/api/response";
import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  createFamily,
  createFamilySchema,
  listMyFamilies,
} from "@/server/services/families.service";

export const GET = withApiHandler(async () => {
  const { user } = await requireAuth();
  return apiSuccess(await listMyFamilies(getDb(), user.id));
});

export const POST = withApiHandler(async (request, { log }) => {
  const { user } = await requireAuth();
  const input = await parseJsonBody(request, createFamilySchema);
  const family = await createFamily(getDb(), user.id, input);
  log.info({ userId: user.id, familyId: family.id }, "family created");
  return apiSuccess(family, { status: 201 });
});
