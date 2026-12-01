import { describe, expect, it } from "vitest";

import { SESSION_TTL_SECONDS } from "@/lib/auth-cookies";
import { endSession, resolveSession, startSession } from "@/server/auth/session";
import { hashToken } from "@/server/auth/tokens";
import { findActiveSessionByTokenHash } from "@/server/repositories/sessions.repository";
import { signIn } from "@/server/services/auth.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db, appClient } = setupTestDatabase();

const DAY = 24 * 60 * 60 * 1000;

describe("sessions", () => {
  it("stores only the token hash", async () => {
    const user = await createTestUser(db);
    const { token, session } = await startSession(db, user.id);

    expect(session.tokenHash).toBe(hashToken(token));
    const rows = await appClient<{ token_hash: string }[]>`SELECT token_hash FROM user_sessions`;
    expect(rows.some((row) => row.token_hash === token)).toBe(false);
  });

  it("resolves a valid token to its user", async () => {
    const user = await createTestUser(db);
    const { token } = await startSession(db, user.id);

    const auth = await resolveSession(db, token);
    expect(auth?.user.id).toBe(user.id);
  });

  it("rejects unknown tokens", async () => {
    expect(await resolveSession(db, "unknown-token")).toBeNull();
  });

  it("extends the expiry when used after more than a day (sliding expiration)", async () => {
    const user = await createTestUser(db);
    const start = new Date();
    const { token, session } = await startSession(db, user.id, start);

    const later = new Date(start.getTime() + 2 * DAY);
    const auth = await resolveSession(db, token, later);

    expect(auth?.session.expiresAt.getTime()).toBe(later.getTime() + SESSION_TTL_SECONDS * 1000);
    const stored = await findActiveSessionByTokenHash(db, session.tokenHash, later);
    expect(stored?.expiresAt.getTime()).toBe(later.getTime() + SESSION_TTL_SECONDS * 1000);
  });

  it("does not extend more than once a day", async () => {
    const user = await createTestUser(db);
    const start = new Date();
    const { token, session } = await startSession(db, user.id, start);

    const auth = await resolveSession(db, token, new Date(start.getTime() + 60 * 60 * 1000));
    expect(auth?.session.expiresAt.getTime()).toBe(session.expiresAt.getTime());
  });

  it("stops working after expiry", async () => {
    const user = await createTestUser(db);
    const start = new Date();
    const { token } = await startSession(db, user.id, start);

    const afterExpiry = new Date(start.getTime() + SESSION_TTL_SECONDS * 1000 + 1000);
    expect(await resolveSession(db, token, afterExpiry)).toBeNull();
  });

  it("is revoked by logout", async () => {
    const user = await createTestUser(db);
    const { token, session } = await startSession(db, user.id);

    await endSession(db, session.id);
    expect(await resolveSession(db, token)).toBeNull();
  });

  it("issues a new session on every sign-in", async () => {
    const first = await signIn(db, { telegramSub: "tg-sign-in", firstName: "Анна" });
    const second = await signIn(db, { telegramSub: "tg-sign-in", firstName: "Анна" });

    expect(second.user.id).toBe(first.user.id);
    expect(second.token).not.toBe(first.token);
    expect(await resolveSession(db, first.token)).not.toBeNull();
  });
});
