import { NextResponse } from "next/server";

import { parseJsonBody } from "@/lib/validation/http";
import { withApiHandler } from "@/server/api/handler";
import { requireAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { markRead, markReadSchema } from "@/server/services/notifications.service";

// `{ ids }` marks those notifications as read; `{}` marks all of them.
export const POST = withApiHandler(async (request) => {
  const { user } = await requireAuth();
  const input = await parseJsonBody(request, markReadSchema);
  await markRead(getDb(), user.id, input);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
