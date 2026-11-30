import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { userSettings } from "@/server/db/schema";
import {
  createSession,
  findActiveSessionByTokenHash,
  revokeAllUserSessions,
  revokeSession,
} from "@/server/repositories/sessions.repository";
import {
  findUserById,
  findUserByTelegramSub,
  upsertUserFromTelegram,
} from "@/server/repositories/users.repository";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

const HOUR = 60 * 60 * 1000;

describe("users repository", () => {
  it("creates a user with default settings on first sign-in", async () => {
    const user = await upsertUserFromTelegram(db, {
      telegramSub: "sub-1",
      telegramUserId: 123456789,
      username: "anna",
      firstName: "Анна",
    });

    expect(await findUserByTelegramSub(db, "sub-1")).toMatchObject({
      id: user.id,
      username: "anna",
    });

    const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, user.id));
    expect(settings).toMatchObject({ theme: "SYSTEM", locale: "ru", timezone: "Europe/Moscow" });
  });

  it("updates the profile on later sign-ins without creating a duplicate", async () => {
    const first = await upsertUserFromTelegram(db, { telegramSub: "sub-2", username: "old" });
    const second = await upsertUserFromTelegram(db, { telegramSub: "sub-2", username: "new" });

    expect(second.id).toBe(first.id);
    expect((await findUserById(db, first.id))?.username).toBe("new");
  });

  it("returns null for unknown users", async () => {
    expect(await findUserByTelegramSub(db, "missing")).toBeNull();
    expect(await findUserById(db, "01900000-0000-7000-8000-000000000000")).toBeNull();
  });
});

describe("sessions repository", () => {
  it("finds an active session by token hash", async () => {
    const user = await createTestUser(db);
    const session = await createSession(db, {
      userId: user.id,
      tokenHash: "hash-active",
      expiresAt: new Date(Date.now() + HOUR),
    });

    expect(await findActiveSessionByTokenHash(db, "hash-active")).toMatchObject({ id: session.id });
  });

  it("does not return expired sessions", async () => {
    const user = await createTestUser(db);
    await createSession(db, {
      userId: user.id,
      tokenHash: "hash-expiring",
      expiresAt: new Date(Date.now() + HOUR),
    });

    const later = new Date(Date.now() + 2 * HOUR);
    expect(await findActiveSessionByTokenHash(db, "hash-expiring", later)).toBeNull();
  });

  it("does not return revoked sessions", async () => {
    const user = await createTestUser(db);
    const session = await createSession(db, {
      userId: user.id,
      tokenHash: "hash-revoked",
      expiresAt: new Date(Date.now() + HOUR),
    });

    expect(await revokeSession(db, session.id)).toBe(true);
    expect(await revokeSession(db, session.id)).toBe(false);
    expect(await findActiveSessionByTokenHash(db, "hash-revoked")).toBeNull();
  });

  it("revokes all sessions of one user only", async () => {
    const alice = await createTestUser(db, "alice");
    const bob = await createTestUser(db, "bob");
    const expiresAt = new Date(Date.now() + HOUR);
    await createSession(db, { userId: alice.id, tokenHash: "a1", expiresAt });
    await createSession(db, { userId: alice.id, tokenHash: "a2", expiresAt });
    await createSession(db, { userId: bob.id, tokenHash: "b1", expiresAt });

    expect(await revokeAllUserSessions(db, alice.id)).toBe(2);
    expect(await findActiveSessionByTokenHash(db, "a1")).toBeNull();
    expect(await findActiveSessionByTokenHash(db, "b1")).not.toBeNull();
  });

  it("rejects duplicate token hashes", async () => {
    const user = await createTestUser(db);
    const expiresAt = new Date(Date.now() + HOUR);
    await createSession(db, { userId: user.id, tokenHash: "dup", expiresAt });

    await expect(
      createSession(db, { userId: user.id, tokenHash: "dup", expiresAt }),
    ).rejects.toThrow();
  });
});
