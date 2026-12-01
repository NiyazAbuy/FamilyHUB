import { NextResponse } from "next/server";

import { baseCookieOptions, ACTIVE_FAMILY_COOKIE } from "@/lib/auth-cookies";
import { withApiHandler } from "@/server/api/handler";
import { clearSessionCookie, endSession, getCurrentAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isSecureOrigin } from "@/server/env";

// Revokes the current session server-side and clears the cookies. Idempotent:
// succeeds even when the user is already signed out.
export const POST = withApiHandler(async (_request, { log }) => {
  const auth = await getCurrentAuth();
  if (auth) {
    await endSession(getDb(), auth.session.id);
    log.info({ userId: auth.user.id }, "user signed out");
  }

  const response = new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
  clearSessionCookie(response);
  response.cookies.set(ACTIVE_FAMILY_COOKIE, "", {
    ...baseCookieOptions(isSecureOrigin()),
    maxAge: 0,
  });
  return response;
});
