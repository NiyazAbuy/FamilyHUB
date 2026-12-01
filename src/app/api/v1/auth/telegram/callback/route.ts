import { timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { baseCookieOptions, LOGIN_FLOW_COOKIE } from "@/lib/auth-cookies";
import { withApiHandler } from "@/server/api/handler";
import { clientAddress, enforceRateLimit, RATE_LIMITS } from "@/server/api/rate-limit";
import { openLoginFlow } from "@/server/auth/login-flow";
import { setSessionCookie } from "@/server/auth/session";
import { exchangeCodeForIdentity, TelegramAuthError } from "@/server/auth/telegram-oidc";
import { getDb } from "@/server/db/client";
import { getServerEnv, isSecureOrigin } from "@/server/env";
import { getTelegramOidcConfig, signIn } from "@/server/services/auth.service";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Handles Telegram's redirect back. Every failure sends the user to the login
// page with a generic error code; details go to the server log only.
export const GET = withApiHandler(async (request, { log }) => {
  enforceRateLimit(RATE_LIMITS.signIn, clientAddress(request));
  const env = getServerEnv();
  const loginUrl = (error: string) => new URL(`/login?error=${error}`, env.NEXT_PUBLIC_APP_URL);

  const fail = (error: string) => {
    const response = NextResponse.redirect(loginUrl(error));
    response.cookies.set(LOGIN_FLOW_COOKIE, "", {
      ...baseCookieOptions(isSecureOrigin()),
      maxAge: 0,
    });
    return response;
  };

  const config = getTelegramOidcConfig();
  if (!config) return fail("unavailable");

  const params = new URL(request.url).searchParams;
  if (params.get("error")) {
    log.info({ providerError: params.get("error") }, "telegram sign-in cancelled or denied");
    return fail("denied");
  }

  const flow = await openLoginFlow(
    (await cookies()).get(LOGIN_FLOW_COOKIE)?.value,
    env.AUTH_SECRET,
  );
  const code = params.get("code");
  const state = params.get("state");

  if (!flow || !code || !state || !safeEqual(state, flow.state)) {
    log.warn({ hasFlow: Boolean(flow), hasCode: Boolean(code) }, "invalid sign-in callback state");
    return fail("expired");
  }

  try {
    const identity = await exchangeCodeForIdentity(config, {
      code,
      codeVerifier: flow.codeVerifier,
      expectedNonce: flow.nonce,
    });
    if (!identity.nonceVerified) {
      log.info("telegram id_token has no nonce claim; relying on state and PKCE");
    }

    const { user, token } = await signIn(getDb(), {
      telegramSub: identity.sub,
      telegramUserId: identity.telegramUserId,
      username: identity.username,
      firstName: identity.firstName,
      lastName: identity.lastName,
      photoUrl: identity.photoUrl,
    });
    log.info({ userId: user.id }, "user signed in with telegram");

    const response = NextResponse.redirect(new URL(flow.returnTo, env.NEXT_PUBLIC_APP_URL));
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(LOGIN_FLOW_COOKIE, "", {
      ...baseCookieOptions(isSecureOrigin()),
      maxAge: 0,
    });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    if (error instanceof TelegramAuthError) {
      log.warn({ reason: error.reason, err: error.cause }, "telegram sign-in failed");
      return fail("failed");
    }
    throw error;
  }
});
