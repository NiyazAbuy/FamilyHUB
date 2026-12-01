import { NextResponse } from "next/server";

import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { preferenceSchema, setChannelPreference } from "@/server/services/channels.service";

// `{ channel: "TELEGRAM" | "WEB_PUSH", enabled }`.
export const PUT = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const input = await parseJsonBody(request, preferenceSchema);
  await setChannelPreference(getDb(), user.id, input);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
