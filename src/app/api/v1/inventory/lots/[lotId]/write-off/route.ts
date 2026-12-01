import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { parseRouteParams, readIdempotencyKey, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { writeOffLot } from "@/server/services/inventory.service";

const paramsSchema = z.object({ lotId: uuidSchema });

// Requires Idempotency-Key. Writes off everything left in the lot.
export const POST = withApiHandler<{ lotId: string }>(async (request, { params }) => {
  const { user } = await requireAuth();
  const { lotId } = await parseRouteParams(params, paramsSchema);
  const key = readIdempotencyKey(request, { required: true });
  return apiSuccess(await writeOffLot(getDb(), user.id, lotId, key));
});
