import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { Database } from "@/server/db/client";
import { familyMembers } from "@/server/db/schema";
import {
  createFamilyWithCreator,
  findFamilyForMember,
  isActiveMember,
  listActiveMembers,
  listFamiliesForUser,
} from "@/server/repositories/families.repository";
import {
  acceptInvitation,
  createInvitation,
  revokeInvitation,
} from "@/server/repositories/invitations.repository";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

const DAY = 24 * 60 * 60 * 1000;

function createFamily(database: Database, createdBy: string, name = "Семья") {
  return createFamilyWithCreator(database, {
    name,
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
    createdBy,
  });
}

describe("families repository", () => {
  it("creates a family with the creator as an active member", async () => {
    const user = await createTestUser(db);
    const family = await createFamily(db, user.id);

    expect(await isActiveMember(db, { familyId: family.id, userId: user.id })).toBe(true);
    expect(await listFamiliesForUser(db, user.id)).toEqual([family]);
  });

  it("denies cross-family access for non-members", async () => {
    const alice = await createTestUser(db, "alice");
    const mallory = await createTestUser(db, "mallory");
    const aliceFamily = await createFamily(db, alice.id, "Семья Алисы");
    await createFamily(db, mallory.id, "Семья Мэллори");

    // Mallory knows (or guesses) Alice's family ID.
    expect(
      await findFamilyForMember(db, { familyId: aliceFamily.id, userId: mallory.id }),
    ).toBeNull();
    expect(await isActiveMember(db, { familyId: aliceFamily.id, userId: mallory.id })).toBe(false);
    expect((await listFamiliesForUser(db, mallory.id)).map((f) => f.id)).not.toContain(
      aliceFamily.id,
    );
  });

  it("allows only one active membership per user and family", async () => {
    const user = await createTestUser(db);
    const family = await createFamily(db, user.id);

    await expect(
      db.insert(familyMembers).values({ familyId: family.id, userId: user.id }),
    ).rejects.toThrow();
  });

  it("allows rejoining after leaving and keeps membership history", async () => {
    const owner = await createTestUser(db, "owner");
    const member = await createTestUser(db, "member");
    const family = await createFamily(db, owner.id);

    await db.insert(familyMembers).values({ familyId: family.id, userId: member.id });
    await db
      .update(familyMembers)
      .set({ leftAt: new Date(Date.now() + 1000) })
      .where(and(eq(familyMembers.familyId, family.id), eq(familyMembers.userId, member.id)));

    expect(await isActiveMember(db, { familyId: family.id, userId: member.id })).toBe(false);

    await db.insert(familyMembers).values({ familyId: family.id, userId: member.id });
    expect(await isActiveMember(db, { familyId: family.id, userId: member.id })).toBe(true);
    expect(await listActiveMembers(db, family.id)).toHaveLength(2);
  });

  it("hides soft-deleted families", async () => {
    const user = await createTestUser(db);
    const family = await createFamily(db, user.id);
    const { families } = await import("@/server/db/schema");
    await db.update(families).set({ deletedAt: new Date() }).where(eq(families.id, family.id));

    expect(await findFamilyForMember(db, { familyId: family.id, userId: user.id })).toBeNull();
    expect(await listFamiliesForUser(db, user.id)).toEqual([]);
  });
});

describe("invitations repository", () => {
  async function setup() {
    const inviter = await createTestUser(db, "inviter");
    const invitee = await createTestUser(db, "invitee");
    const family = await createFamily(db, inviter.id);
    const invitation = await createInvitation(db, {
      familyId: family.id,
      tokenHash: `token-${family.id}`,
      createdBy: inviter.id,
      expiresAt: new Date(Date.now() + 3 * DAY),
    });
    return { inviter, invitee, family, invitation };
  }

  it("accepts a valid invitation and adds the member", async () => {
    const { invitee, family, invitation } = await setup();

    const result = await acceptInvitation(db, {
      tokenHash: invitation.tokenHash,
      userId: invitee.id,
    });

    expect(result).toEqual({ status: "ACCEPTED", familyId: family.id });
    expect(await isActiveMember(db, { familyId: family.id, userId: invitee.id })).toBe(true);
  });

  it("is single-use", async () => {
    const { invitee, invitation } = await setup();
    const other = await createTestUser(db, "other");
    await acceptInvitation(db, { tokenHash: invitation.tokenHash, userId: invitee.id });

    const second = await acceptInvitation(db, {
      tokenHash: invitation.tokenHash,
      userId: other.id,
    });
    expect(second).toEqual({ status: "ALREADY_USED" });
  });

  it("rejects expired invitations", async () => {
    const { invitee, family, invitation } = await setup();

    const result = await acceptInvitation(db, {
      tokenHash: invitation.tokenHash,
      userId: invitee.id,
      now: new Date(Date.now() + 4 * DAY),
    });

    expect(result).toEqual({ status: "EXPIRED" });
    expect(await isActiveMember(db, { familyId: family.id, userId: invitee.id })).toBe(false);
  });

  it("rejects revoked invitations", async () => {
    const { invitee, family, invitation } = await setup();
    expect(await revokeInvitation(db, { familyId: family.id, invitationId: invitation.id })).toBe(
      true,
    );

    const result = await acceptInvitation(db, {
      tokenHash: invitation.tokenHash,
      userId: invitee.id,
    });
    expect(result).toEqual({ status: "REVOKED" });
  });

  it("returns NOT_FOUND for unknown tokens", async () => {
    const { invitee } = await setup();
    expect(await acceptInvitation(db, { tokenHash: "nope", userId: invitee.id })).toEqual({
      status: "NOT_FOUND",
    });
  });

  it("does not consume the invitation for an existing member", async () => {
    const { inviter, invitee, family, invitation } = await setup();

    expect(
      await acceptInvitation(db, { tokenHash: invitation.tokenHash, userId: inviter.id }),
    ).toEqual({ status: "ALREADY_MEMBER", familyId: family.id });
    expect(
      await acceptInvitation(db, { tokenHash: invitation.tokenHash, userId: invitee.id }),
    ).toEqual({ status: "ACCEPTED", familyId: family.id });
  });

  it("cannot be revoked through another family's ID", async () => {
    const { invitation } = await setup();
    const stranger = await createTestUser(db, "stranger");
    const otherFamily = await createFamily(db, stranger.id, "Чужая семья");

    expect(
      await revokeInvitation(db, { familyId: otherFamily.id, invitationId: invitation.id }),
    ).toBe(false);
  });

  it("lets exactly one of two concurrent acceptances succeed", async () => {
    const { invitation } = await setup();
    const first = await createTestUser(db, "first");
    const second = await createTestUser(db, "second");

    const results = await Promise.all([
      acceptInvitation(db, { tokenHash: invitation.tokenHash, userId: first.id }),
      acceptInvitation(db, { tokenHash: invitation.tokenHash, userId: second.id }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["ACCEPTED", "ALREADY_USED"]);
  });
});
