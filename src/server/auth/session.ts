import "server-only";

import { cookies } from "next/headers";
import { connection } from "next/server";
import type { NextResponse } from "next/server";
import { cache } from "react";

import {
  baseCookieOptions,
  SESSION_EXTEND_INTERVAL_SECONDS,
  SESSION_TTL_SECONDS,
  sessionCookieName,
} from "@/lib/auth-cookies";
import { AppError } from "@/lib/errors/app-error";
import { getDb, type DbExecutor } from "@/server/db/client";
import type { User, UserSession } from "@/server/db/schema";
import { isSecureOrigin } from "@/server/env";
import {
  createSession,
  extendSession,
  findActiveSessionByTokenHash,
  revokeSession,
} from "@/server/repositories/sessions.repository";
import { findUserById } from "@/server/repositories/users.repository";

import { generateToken, hashToken } from "./tokens";

export type AuthContext = { user: User; session: UserSession };

// Creates a new session (a fresh token on every login, so a pre-login session
// identifier can never be reused). Returns the raw token for the cookie only.
export async function startSession(db: DbExecutor, userId: string, now = new Date()) {
  const token = generateToken();
  const session = await createSession(db, {
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
  });
  return { token, session };
}

// Resolves a raw session token to an active session and its user. Pushes the
// expiry forward (sliding expiration) at most once per interval.
export async function resolveSession(
  db: DbExecutor,
  token: string,
  now = new Date(),
): Promise<AuthContext | null> {
  const session = await findActiveSessionByTokenHash(db, hashToken(token), now);
  if (!session) return null;

  const user = await findUserById(db, session.userId);
  if (!user) return null;

  const renewedExpiry = now.getTime() + SESSION_TTL_SECONDS * 1000;
  if (renewedExpiry - session.expiresAt.getTime() >= SESSION_EXTEND_INTERVAL_SECONDS * 1000) {
    const expiresAt = new Date(renewedExpiry);
    await extendSession(db, session.id, expiresAt);
    return { user, session: { ...session, expiresAt } };
  }

  return { user, session };
}

// Current request's authentication, memoized per request.
export const getCurrentAuth = cache(async (): Promise<AuthContext | null> => {
  const token = (await cookies()).get(sessionCookieName(isSecureOrigin()))?.value;
  if (!token || token.length > 128) return null;
  // Session checks read the clock and the database, so they must run at
  // request time, never during (runtime) prerendering or prefetching.
  await connection();
  return resolveSession(getDb(), token);
});

export async function requireAuth(): Promise<AuthContext> {
  const auth = await getCurrentAuth();
  if (!auth) throw new AppError("UNAUTHORIZED", "Authentication required");
  return auth;
}

export async function endSession(db: DbExecutor, sessionId: string): Promise<void> {
  await revokeSession(db, sessionId);
}

export function setSessionCookie(response: NextResponse, token: string): void {
  const secure = isSecureOrigin();
  response.cookies.set(sessionCookieName(secure), token, {
    ...baseCookieOptions(secure),
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const secure = isSecureOrigin();
  response.cookies.set(sessionCookieName(secure), "", { ...baseCookieOptions(secure), maxAge: 0 });
}
