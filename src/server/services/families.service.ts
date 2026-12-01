import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { currencySchema, timezoneSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import type { Family } from "@/server/db/schema";
import {
  createFamilyWithCreator,
  findFamilyForMember,
  listActiveMembers,
  listFamiliesForUser,
  updateFamily,
  type FamilyMemberSummary,
} from "@/server/repositories/families.repository";

export const familyNameSchema = z.string().trim().min(1).max(80);

export const createFamilySchema = z.object({
  name: familyNameSchema,
  timezone: timezoneSchema.default("Europe/Moscow"),
  defaultCurrency: currencySchema.default("RUB"),
});

export const updateFamilySchema = z
  .object({
    name: familyNameSchema,
    timezone: timezoneSchema,
    defaultCurrency: currencySchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export type FamilyDto = {
  id: string;
  name: string;
  timezone: string;
  defaultCurrency: string;
  createdAt: string;
};

export function toFamilyDto(family: Family): FamilyDto {
  return {
    id: family.id,
    name: family.name,
    timezone: family.timezone,
    defaultCurrency: family.defaultCurrency,
    createdAt: family.createdAt.toISOString(),
  };
}

// The single authorization gate for family-scoped operations. Unknown families
// and families the user does not belong to both yield 404, so IDs of other
// families cannot be probed.
export async function requireFamilyMembership(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<Family> {
  const family = await findFamilyForMember(db, { familyId, userId });
  if (!family) throw new AppError("NOT_FOUND", "Family not found");
  return family;
}

export async function createFamily(
  db: Database,
  userId: string,
  input: z.infer<typeof createFamilySchema>,
): Promise<FamilyDto> {
  const family = await createFamilyWithCreator(db, { ...input, createdBy: userId });
  return toFamilyDto(family);
}

export async function listMyFamilies(db: DbExecutor, userId: string): Promise<FamilyDto[]> {
  return (await listFamiliesForUser(db, userId)).map(toFamilyDto);
}

export async function getFamily(db: DbExecutor, userId: string, familyId: string) {
  return toFamilyDto(await requireFamilyMembership(db, userId, familyId));
}

export async function changeFamily(
  db: Database,
  userId: string,
  familyId: string,
  patch: z.infer<typeof updateFamilySchema>,
): Promise<FamilyDto> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const updated = await updateFamily(tx, familyId, patch);
    if (!updated) throw new AppError("NOT_FOUND", "Family not found");
    return toFamilyDto(updated);
  });
}

export type MemberDto = Omit<FamilyMemberSummary, "joinedAt"> & { joinedAt: string };

export async function getMembers(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<MemberDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  const members = await listActiveMembers(db, familyId);
  return members.map((member) => ({ ...member, joinedAt: member.joinedAt.toISOString() }));
}

// Resolves the family to show: the remembered one if the user still belongs
// to it, otherwise the first family; null when the user has no family yet.
export async function resolveActiveFamily(
  db: DbExecutor,
  userId: string,
  rememberedFamilyId: string | undefined,
): Promise<{ active: FamilyDto | null; families: FamilyDto[] }> {
  const families = await listMyFamilies(db, userId);
  const active = families.find((family) => family.id === rememberedFamilyId) ?? families[0] ?? null;
  return { active, families };
}
