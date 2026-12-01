import "server-only";

import { and, eq, gt, isNull } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import { userSessions, type UserSession } from "@/server/db/schema";

export async function createSession(
  db: DbExecutor,
  input: { userId: string; tokenHash: string; expiresAt: Date },
): Promise<UserSession> {
  const [session] = await db.insert(userSessions).values(input).returning();
  if (!session) throw new Error("Session insert returned no row");
  return session;
}

// Returns the session only if it is neither revoked nor expired.
export async function findActiveSessionByTokenHash(
  db: DbExecutor,
  tokenHash: string,
  now: Date = new Date(),
): Promise<UserSession | null> {
  const [session] = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);
  return session ?? null;
}

export async function extendSession(
  db: DbExecutor,
  sessionId: string,
  expiresAt: Date,
): Promise<void> {
  await db
    .update(userSessions)
    .set({ expiresAt })
    .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));
}

export async function revokeSession(
  db: DbExecutor,
  sessionId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const revoked = await db
    .update(userSessions)
    .set({ revokedAt: now })
    .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)))
    .returning({ id: userSessions.id });
  return revoked.length > 0;
}

export async function revokeAllUserSessions(
  db: DbExecutor,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const revoked = await db
    .update(userSessions)
    .set({ revokedAt: now })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)))
    .returning({ id: userSessions.id });
  return revoked.length;
}

// Used by long-lived connections (SSE) to notice logout or expiry.
export async function isSessionActive(
  db: DbExecutor,
  sessionId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const [row] = await db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(
      and(
        eq(userSessions.id, sessionId),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);
  return row !== undefined;
}
