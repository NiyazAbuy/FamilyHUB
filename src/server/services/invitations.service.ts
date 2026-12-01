import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { generateToken, hashToken } from "@/server/auth/tokens";
import type { Database, DbExecutor } from "@/server/db/client";
import type { FamilyInvitation } from "@/server/db/schema";
import { getServerEnv } from "@/server/env";
import {
  acceptInvitation,
  createInvitation,
  findInvitationPreview,
  listPendingInvitations,
  revokeInvitation,
} from "@/server/repositories/invitations.repository";

import { requireFamilyMembership } from "./families.service";

export const INVITATION_DEFAULT_HOURS = 72;
export const INVITATION_MAX_HOURS = 168;

export const createInvitationSchema = z.object({
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(INVITATION_MAX_HOURS)
    .default(INVITATION_DEFAULT_HOURS),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(20).max(128),
});

export type InvitationDto = {
  id: string;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
};

function toInvitationDto(invitation: FamilyInvitation): InvitationDto {
  return {
    id: invitation.id,
    createdAt: invitation.createdAt.toISOString(),
    expiresAt: invitation.expiresAt.toISOString(),
    createdBy: invitation.createdBy,
  };
}

export function invitationUrl(token: string): string {
  return new URL(`/invite/${token}`, getServerEnv().NEXT_PUBLIC_APP_URL).toString();
}

// Any family member may invite (members have equal permissions). The raw token
// is returned only here, to the inviter; the database stores its hash.
export async function createFamilyInvitation(
  db: DbExecutor,
  userId: string,
  familyId: string,
  input: z.infer<typeof createInvitationSchema>,
  now = new Date(),
) {
  await requireFamilyMembership(db, userId, familyId);
  const token = generateToken();
  const invitation = await createInvitation(db, {
    familyId,
    tokenHash: hashToken(token),
    createdBy: userId,
    expiresAt: new Date(now.getTime() + input.expiresInHours * 60 * 60 * 1000),
  });
  return { invitation: toInvitationDto(invitation), token, url: invitationUrl(token) };
}

export async function getPendingInvitations(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<InvitationDto[]> {
  await requireFamilyMembership(db, userId, familyId);
  return (await listPendingInvitations(db, familyId)).map(toInvitationDto);
}

export async function cancelInvitation(
  db: DbExecutor,
  userId: string,
  familyId: string,
  invitationId: string,
): Promise<void> {
  await requireFamilyMembership(db, userId, familyId);
  const revoked = await revokeInvitation(db, { familyId, invitationId });
  if (!revoked) throw new AppError("NOT_FOUND", "Pending invitation not found");
}

export type InvitationFailureReason = "EXPIRED" | "REVOKED" | "ALREADY_USED";

export async function acceptFamilyInvitation(
  db: Database,
  userId: string,
  token: string,
): Promise<{ familyId: string; alreadyMember: boolean }> {
  const result = await acceptInvitation(db, { tokenHash: hashToken(token), userId });

  switch (result.status) {
    case "ACCEPTED":
      return { familyId: result.familyId, alreadyMember: false };
    case "ALREADY_MEMBER":
      return { familyId: result.familyId, alreadyMember: true };
    case "NOT_FOUND":
      throw new AppError("NOT_FOUND", "Invitation not found");
    default:
      throw new AppError("UNPROCESSABLE", "Invitation cannot be accepted", {
        details: [{ reason: result.status satisfies InvitationFailureReason }],
      });
  }
}

export type InvitationPreviewDto =
  | { status: "VALID"; familyName: string; expiresAt: string }
  | { status: "NOT_FOUND" | InvitationFailureReason };

// For the invitation page. The family name is revealed only for a usable
// invitation, to whoever holds the token.
export async function previewInvitation(
  db: DbExecutor,
  token: string,
  now = new Date(),
): Promise<InvitationPreviewDto> {
  if (token.length < 20 || token.length > 128) return { status: "NOT_FOUND" };
  const preview = await findInvitationPreview(db, hashToken(token));
  if (!preview) return { status: "NOT_FOUND" };

  const { invitation } = preview;
  if (invitation.revokedAt) return { status: "REVOKED" };
  if (invitation.acceptedAt) return { status: "ALREADY_USED" };
  if (invitation.expiresAt <= now) return { status: "EXPIRED" };
  return {
    status: "VALID",
    familyName: preview.familyName,
    expiresAt: invitation.expiresAt.toISOString(),
  };
}
