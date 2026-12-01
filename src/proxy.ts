import { NextResponse, type NextRequest } from "next/server";

import { baseCookieOptions, SESSION_TTL_SECONDS, sessionCookieName } from "@/lib/auth-cookies";
import { REQUEST_ID_HEADER } from "@/lib/request-id";

const secure = (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https:");
const SESSION_COOKIE = sessionCookieName(secure);

export function proxy(request: NextRequest) {
  // A fresh request ID for every request. A client-supplied value is always
  // overwritten so it cannot be used to forge log correlation.
  const requestId = crypto.randomUUID();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(REQUEST_ID_HEADER, requestId);

  // Sliding session: keep the browser cookie alive while the user is active.
  // The database remains the source of truth (expiry and revocation are
  // checked server-side), so refreshing a stale cookie grants nothing.
  const sessionToken = request.cookies.get(SESSION_COOKIE)?.value;
  // Auth routes set or clear the session cookie themselves; never race them.
  const isAuthRoute = request.nextUrl.pathname.startsWith("/api/v1/auth/");
  if (sessionToken && !isAuthRoute && request.method === "GET") {
    response.cookies.set(SESSION_COOKIE, sessionToken, {
      ...baseCookieOptions(secure),
      maxAge: SESSION_TTL_SECONDS,
    });
  }

  return response;
}

export const config = {
  // Everything except static assets and image optimization.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|manifest.webmanifest|sw.js).*)",
  ],
};
