import { NextResponse } from "next/server";

import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  removePushSubscription,
  savePushSubscription,
} from "@/server/services/channels.service";

// Saves this browser's push subscription (PushSubscription.toJSON()).
export const POST = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const input = await parseJsonBody(request, pushSubscriptionSchema);
  await savePushSubscription(getDb(), user.id, input, request.headers.get("user-agent"));
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});

export const DELETE = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const input = await parseJsonBody(request, pushUnsubscribeSchema);
  await removePushSubscription(getDb(), user.id, input);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
