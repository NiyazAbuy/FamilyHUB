import { NextResponse } from "next/server";

import { baseCookieOptions, LOGIN_FLOW_COOKIE } from "@/lib/auth-cookies";
import { sanitizeReturnPath } from "@/lib/return-path";
import { withApiHandler } from "@/server/api/handler";
import { clientAddress, enforceRateLimit, RATE_LIMITS } from "@/server/api/rate-limit";
import { LOGIN_FLOW_TTL_SECONDS, sealLoginFlow } from "@/server/auth/login-flow";
import { buildAuthorizationRequest } from "@/server/auth/telegram-oidc";
import { getServerEnv, isSecureOrigin } from "@/server/env";
import { getTelegramOidcConfig } from "@/server/services/auth.service";

// Starts Telegram sign-in: stores state, nonce, and the PKCE verifier in an
// encrypted short-lived cookie, then redirects the browser to Telegram.
export const GET = withApiHandler(async (request) => {
  enforceRateLimit(RATE_LIMITS.signIn, clientAddress(request));
  const env = getServerEnv();
  const config = getTelegramOidcConfig();
  if (!config) {
    return NextResponse.redirect(new URL("/login?error=unavailable", env.NEXT_PUBLIC_APP_URL));
  }

  const returnTo = sanitizeReturnPath(new URL(request.url).searchParams.get("returnTo"));
  const authRequest = buildAuthorizationRequest(config);
  const sealed = await sealLoginFlow(
    {
      state: authRequest.state,
      nonce: authRequest.nonce,
      codeVerifier: authRequest.codeVerifier,
      returnTo,
    },
    env.AUTH_SECRET,
  );

  const response = NextResponse.redirect(authRequest.url);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(LOGIN_FLOW_COOKIE, sealed, {
    ...baseCookieOptions(isSecureOrigin()),
    maxAge: LOGIN_FLOW_TTL_SECONDS,
  });
  return response;
});
