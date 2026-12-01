import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { hashToken } from "@/server/auth/tokens";
import { familyInvitations } from "@/server/db/schema";
import {
  changeFamily,
  createFamily,
  getFamily,
  getMembers,
  resolveActiveFamily,
} from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  cancelInvitation,
  createFamilyInvitation,
  getPendingInvitations,
  previewInvitation,
} from "@/server/services/invitations.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

const defaults = { timezone: "Europe/Moscow", defaultCurrency: "RUB" };

async function expectAppError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

describe("families service", () => {
  it("lets members read and update their family", async () => {
    const user = await createTestUser(db);
    const family = await createFamily(db, user.id, { name: "Семья", ...defaults });

    const updated = await changeFamily(db, user.id, family.id, {
      name: "Новое название",
      timezone: "Asia/Novosibirsk",
    });

    expect(updated).toMatchObject({ name: "Новое название", timezone: "Asia/Novosibirsk" });
    expect(await getFamily(db, user.id, family.id)).toEqual(updated);
  });

  it("returns NOT_FOUND to non-members for every family operation", async () => {
    const alice = await createTestUser(db, "alice");
    const mallory = await createTestUser(db, "mallory");
    const family = await createFamily(db, alice.id, { name: "Семья Алисы", ...defaults });

    await expectAppError(getFamily(db, mallory.id, family.id), "NOT_FOUND");
    await expectAppError(getMembers(db, mallory.id, family.id), "NOT_FOUND");
    await expectAppError(changeFamily(db, mallory.id, family.id, { name: "Взлом" }), "NOT_FOUND");
    await expectAppError(
      createFamilyInvitation(db, mallory.id, family.id, { expiresInHours: 72 }),
      "NOT_FOUND",
    );
    await expectAppError(getPendingInvitations(db, mallory.id, family.id), "NOT_FOUND");

    expect((await getFamily(db, alice.id, family.id)).name).toBe("Семья Алисы");
  });

  it("resolves the active family from a remembered ID only if the user is a member", async () => {
    const alice = await createTestUser(db, "alice");
    const bob = await createTestUser(db, "bob");
    const first = await createFamily(db, alice.id, { name: "Первая", ...defaults });
    const second = await createFamily(db, alice.id, { name: "Вторая", ...defaults });
    const foreign = await createFamily(db, bob.id, { name: "Чужая", ...defaults });

    expect((await resolveActiveFamily(db, alice.id, second.id)).active?.id).toBe(second.id);
    expect((await resolveActiveFamily(db, alice.id, foreign.id)).active?.id).toBe(first.id);
    expect((await resolveActiveFamily(db, alice.id, undefined)).families).toHaveLength(2);
    expect(
      (await resolveActiveFamily(db, (await createTestUser(db)).id, undefined)).active,
    ).toBeNull();
  });
});

describe("invitations service", () => {
  async function familyWithInvitation(expiresInHours = 72) {
    const inviter = await createTestUser(db, "inviter");
    const family = await createFamily(db, inviter.id, { name: "Семья", ...defaults });
    const created = await createFamilyInvitation(db, inviter.id, family.id, { expiresInHours });
    return { inviter, family, ...created };
  }

  it("returns the raw token and link only on creation and stores the hash", async () => {
    const { token, url, invitation } = await familyWithInvitation();

    expect(url).toBe(`http://localhost:3000/invite/${token}`);
    const [stored] = await db
      .select()
      .from(familyInvitations)
      .where(eq(familyInvitations.id, invitation.id));
    expect(stored?.tokenHash).toBe(hashToken(token));
  });

  it("lets two users end up in the same family", async () => {
    const { inviter, family, token } = await familyWithInvitation();
    const invitee = await createTestUser(db, "invitee");

    expect(await previewInvitation(db, token)).toMatchObject({
      status: "VALID",
      familyName: "Семья",
    });
    expect(await acceptFamilyInvitation(db, invitee.id, token)).toEqual({
      familyId: family.id,
      alreadyMember: false,
    });

    const members = await getMembers(db, inviter.id, family.id);
    expect(members.map((member) => member.userId).sort()).toEqual([inviter.id, invitee.id].sort());
    expect((await getPendingInvitations(db, inviter.id, family.id)).length).toBe(0);
  });

  it("rejects expired invitations", async () => {
    const { token, invitation } = await familyWithInvitation(1);
    await db
      .update(familyInvitations)
      .set({
        expiresAt: new Date(Date.now() - 1000),
        createdAt: new Date(Date.now() - 2 * 3600_000),
      })
      .where(eq(familyInvitations.id, invitation.id));
    const invitee = await createTestUser(db, "late");

    expect(await previewInvitation(db, token)).toEqual({ status: "EXPIRED" });
    const error = await expectAppError(
      acceptFamilyInvitation(db, invitee.id, token),
      "UNPROCESSABLE",
    );
    expect(error.details).toEqual([{ reason: "EXPIRED" }]);
  });

  it("rejects revoked invitations", async () => {
    const { inviter, family, token, invitation } = await familyWithInvitation();
    await cancelInvitation(db, inviter.id, family.id, invitation.id);
    const invitee = await createTestUser(db, "invitee");

    expect(await previewInvitation(db, token)).toEqual({ status: "REVOKED" });
    const error = await expectAppError(
      acceptFamilyInvitation(db, invitee.id, token),
      "UNPROCESSABLE",
    );
    expect(error.details).toEqual([{ reason: "REVOKED" }]);
  });

  it("rejects reuse of an accepted invitation", async () => {
    const { token } = await familyWithInvitation();
    await acceptFamilyInvitation(db, (await createTestUser(db, "first")).id, token);

    const error = await expectAppError(
      acceptFamilyInvitation(db, (await createTestUser(db, "second")).id, token),
      "UNPROCESSABLE",
    );
    expect(error.details).toEqual([{ reason: "ALREADY_USED" }]);
  });

  it("returns NOT_FOUND for unknown tokens", async () => {
    const user = await createTestUser(db);
    await expectAppError(acceptFamilyInvitation(db, user.id, "x".repeat(43)), "NOT_FOUND");
    expect(await previewInvitation(db, "x".repeat(43))).toEqual({ status: "NOT_FOUND" });
  });

  it("does not let another family's member revoke an invitation", async () => {
    const { invitation, family } = await familyWithInvitation();
    const mallory = await createTestUser(db, "mallory");
    const malloryFamily = await createFamily(db, mallory.id, { name: "Чужая", ...defaults });

    await expectAppError(cancelInvitation(db, mallory.id, family.id, invitation.id), "NOT_FOUND");
    await expectAppError(
      cancelInvitation(db, mallory.id, malloryFamily.id, invitation.id),
      "NOT_FOUND",
    );
  });

  it("handles one user accepting two invitations to the same family concurrently", async () => {
    const inviter = await createTestUser(db, "inviter");
    const family = await createFamily(db, inviter.id, { name: "Семья", ...defaults });
    const first = await createFamilyInvitation(db, inviter.id, family.id, { expiresInHours: 72 });
    const second = await createFamilyInvitation(db, inviter.id, family.id, { expiresInHours: 72 });
    const invitee = await createTestUser(db, "invitee");

    const results = await Promise.all([
      acceptFamilyInvitation(db, invitee.id, first.token),
      acceptFamilyInvitation(db, invitee.id, second.token),
    ]);

    expect(results.map((result) => result.alreadyMember).sort()).toEqual([false, true]);
    expect(await getMembers(db, inviter.id, family.id)).toHaveLength(2);
  });
});
