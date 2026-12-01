import { NextResponse } from "next/server";

import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { unlinkTelegram } from "@/server/services/channels.service";

// Disconnects the bot from the current user's account.
export const DELETE = withApiHandler(async () => {
  const { user } = await requireAuth();
  await unlinkTelegram(getDb(), user.id);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
