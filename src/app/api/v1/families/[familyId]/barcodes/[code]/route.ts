import { z } from "zod";

import { apiSuccess } from "@/lib/api/response";
import { barcodeSchema } from "@/lib/barcode";
import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { enforceRateLimit, RATE_LIMITS } from "@/server/api/rate-limit";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { lookupBarcode } from "@/server/services/barcodes.service";

type Params = { familyId: string; code: string };
const paramsSchema = z.object({ familyId: uuidSchema, code: barcodeSchema });

// The family's product for a scanned code, or a name suggested by Open Food Facts.
export const GET = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { familyId, code } = await parseRouteParams(params, paramsSchema);
  enforceRateLimit(RATE_LIMITS.barcodeLookup, user.id);
  return apiSuccess(await lookupBarcode(getDb(), user.id, familyId, code));
});
