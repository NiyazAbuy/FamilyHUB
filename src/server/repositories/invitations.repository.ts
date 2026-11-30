import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import type { Database, DbExecutor } from "@/server/db/client";
import {
  families,
  familyInvitations,
  familyMembers,
  type FamilyInvitation,
} from "@/server/db/schema";

export async function createInvitation(
  db: DbExecutor,
  input: { familyId: string; tokenHash: string; createdBy: string; expiresAt: Date },
): Promise<FamilyInvitation> {
  const [invitation] = await db.insert(familyInvitations).values(input).returning();
  if (!invitation) throw new Error("Invitation insert returned no row");
  return invitation;
}

export type AcceptInvitationResult =
  | { status: "ACCEPTED"; familyId: string }
  | { status: "ALREADY_MEMBER"; familyId: string }
  | { status: "NOT_FOUND" | "EXPIRED" | "REVOKED" | "ALREADY_USED" };

// Accepts a single-use invitation atomically. The invitation row is locked so
// concurrent acceptances of the same token cannot both succeed.
export async function acceptInvitation(
  db: Database,
  input: { tokenHash: string; userId: string; now?: Date },
): Promise<AcceptInvitationResult> {
  const now = input.now ?? new Date();

  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select()
      .from(familyInvitations)
      .innerJoin(families, eq(families.id, familyInvitations.familyId))
      .where(and(eq(familyInvitations.tokenHash, input.tokenHash), isNull(families.deletedAt)))
      .for("update", { of: familyInvitations })
      .limit(1)
      .then((rows) => rows.map((row) => row.family_invitations));

    if (!invitation) return { status: "NOT_FOUND" };
    if (invitation.revokedAt) return { status: "REVOKED" };
    if (invitation.acceptedAt) return { status: "ALREADY_USED" };
    if (invitation.expiresAt <= now) return { status: "EXPIRED" };

    const [existing] = await tx
      .select({ id: familyMembers.id })
      .from(familyMembers)
      .where(
        and(
          eq(familyMembers.familyId, invitation.familyId),
          eq(familyMembers.userId, input.userId),
          isNull(familyMembers.leftAt),
        ),
      )
      .limit(1);

    // Do not consume the invitation for someone who is already a member.
    if (existing) return { status: "ALREADY_MEMBER", familyId: invitation.familyId };

    await tx
      .update(familyInvitations)
      .set({ acceptedBy: input.userId, acceptedAt: now })
      .where(eq(familyInvitations.id, invitation.id));

    await tx
      .insert(familyMembers)
      .values({ familyId: invitation.familyId, userId: input.userId, joinedAt: now });

    return { status: "ACCEPTED", familyId: invitation.familyId };
  });
}

// Revokes a pending invitation. Scoped by family so an ID from another family
// is never affected. Returns false when nothing was revoked.
export async function revokeInvitation(
  db: DbExecutor,
  input: { familyId: string; invitationId: string; now?: Date },
): Promise<boolean> {
  const revoked = await db
    .update(familyInvitations)
    .set({ revokedAt: input.now ?? new Date() })
    .where(
      and(
        eq(familyInvitations.id, input.invitationId),
        eq(familyInvitations.familyId, input.familyId),
        isNull(familyInvitations.acceptedAt),
        isNull(familyInvitations.revokedAt),
      ),
    )
    .returning({ id: familyInvitations.id });
  return revoked.length > 0;
}
