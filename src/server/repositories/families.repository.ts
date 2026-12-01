import "server-only";

import { and, asc, eq, isNull } from "drizzle-orm";

import type { Database, DbExecutor } from "@/server/db/client";
import { families, familyMembers, users, type Family } from "@/server/db/schema";

const activeMembership = (familyId: string, userId: string) =>
  and(
    eq(familyMembers.familyId, familyId),
    eq(familyMembers.userId, userId),
    isNull(familyMembers.leftAt),
  );

// Creates a family and the creator's membership atomically.
export async function createFamilyWithCreator(
  db: Database,
  input: { name: string; timezone: string; defaultCurrency: string; createdBy: string },
): Promise<Family> {
  return db.transaction(async (tx) => {
    const [family] = await tx.insert(families).values(input).returning();
    if (!family) throw new Error("Family insert returned no row");

    await tx.insert(familyMembers).values({ familyId: family.id, userId: input.createdBy });
    return family;
  });
}

// Callers must verify membership first. Returns null for deleted families.
export async function updateFamily(
  db: DbExecutor,
  familyId: string,
  patch: Partial<Pick<Family, "name" | "timezone" | "defaultCurrency">>,
): Promise<Family | null> {
  const [family] = await db
    .update(families)
    .set(patch)
    .where(and(eq(families.id, familyId), isNull(families.deletedAt)))
    .returning();
  return family ?? null;
}

export async function isActiveMember(
  db: DbExecutor,
  input: { familyId: string; userId: string },
): Promise<boolean> {
  const [row] = await db
    .select({ id: familyMembers.id })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .where(and(activeMembership(input.familyId, input.userId), isNull(families.deletedAt)))
    .limit(1);
  return row !== undefined;
}

// Membership-scoped lookup: returns null both for unknown families and for
// families the user does not belong to, so callers cannot probe foreign IDs.
export async function findFamilyForMember(
  db: DbExecutor,
  input: { familyId: string; userId: string },
): Promise<Family | null> {
  const [row] = await db
    .select({ family: families })
    .from(families)
    .innerJoin(familyMembers, eq(familyMembers.familyId, families.id))
    .where(and(activeMembership(input.familyId, input.userId), isNull(families.deletedAt)))
    .limit(1);
  return row?.family ?? null;
}

export async function listFamiliesForUser(db: DbExecutor, userId: string): Promise<Family[]> {
  const rows = await db
    .select({ family: families })
    .from(families)
    .innerJoin(familyMembers, eq(familyMembers.familyId, families.id))
    .where(
      and(
        eq(familyMembers.userId, userId),
        isNull(familyMembers.leftAt),
        isNull(families.deletedAt),
      ),
    )
    .orderBy(asc(familyMembers.joinedAt));
  return rows.map((row) => row.family);
}

export type FamilyMemberSummary = {
  userId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  photoUrl: string | null;
  joinedAt: Date;
};

// Callers must verify the requester's membership (e.g. with isActiveMember) first.
export async function listActiveMembers(
  db: DbExecutor,
  familyId: string,
): Promise<FamilyMemberSummary[]> {
  return db
    .select({
      userId: users.id,
      username: users.username,
      firstName: users.firstName,
      lastName: users.lastName,
      photoUrl: users.photoUrl,
      joinedAt: familyMembers.joinedAt,
    })
    .from(familyMembers)
    .innerJoin(users, eq(users.id, familyMembers.userId))
    .where(and(eq(familyMembers.familyId, familyId), isNull(familyMembers.leftAt)))
    .orderBy(asc(familyMembers.joinedAt));
}
