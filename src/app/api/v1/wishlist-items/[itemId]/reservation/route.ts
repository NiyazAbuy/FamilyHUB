import { NextResponse } from "next/server";
import { z } from "zod";

import { parseRouteParams, uuidSchema } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { releaseWish, reserveWish } from "@/server/services/wishlists.service";

type Params = { itemId: string };
const paramsSchema = z.object({ itemId: uuidSchema });
const noContent = () =>
  new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

// «Я подарю». Reserving again is a no-op; someone else's reservation → 409.
export const PUT = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  await reserveWish(getDb(), user.id, itemId);
  return noContent();
});

export const DELETE = withApiHandler<Params>(async (_request, { params }) => {
  const { user } = await requireAuth();
  const { itemId } = await parseRouteParams(params, paramsSchema);
  await releaseWish(getDb(), user.id, itemId);
  return noContent();
});
