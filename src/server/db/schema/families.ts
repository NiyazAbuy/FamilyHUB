import { sql } from "drizzle-orm";
import { char, check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { users } from "./users";

export const families = pgTable(
  "families",
  {
    id: primaryId(),
    name: text("name").notNull(),
    timezone: text("timezone").notNull().default("Europe/Moscow"),
    defaultCurrency: char("default_currency", { length: 3 }).notNull().default("RUB"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    check("families_name_not_blank", sql`btrim(${t.name}) <> ''`),
    check("families_default_currency_format", sql`${t.defaultCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const familyMembers = pgTable(
  "family_members",
  {
    id: primaryId(),
    familyId: uuid("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    joinedAt: timestamptz("joined_at").notNull().defaultNow(),
    leftAt: timestamptz("left_at"),
  },
  (t) => [
    // At most one active membership per (family, user); history rows keep left_at.
    uniqueIndex("family_members_active_unique")
      .on(t.familyId, t.userId)
      .where(sql`${t.leftAt} IS NULL`),
    index("family_members_user_left_idx").on(t.userId, t.leftAt),
    index("family_members_family_left_idx").on(t.familyId, t.leftAt),
    check(
      "family_members_left_after_joined",
      sql`${t.leftAt} IS NULL OR ${t.leftAt} >= ${t.joinedAt}`,
    ),
  ],
);

export const familyInvitations = pgTable(
  "family_invitations",
  {
    id: primaryId(),
    familyId: uuid("family_id")
      .notNull()
      .references(() => families.id, { onDelete: "restrict" }),
    // SHA-256 hash of the invitation token; the raw token is shown only to the inviter.
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    expiresAt: timestamptz("expires_at").notNull(),
    acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "restrict" }),
    acceptedAt: timestamptz("accepted_at"),
    revokedAt: timestamptz("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("family_invitations_family_created_idx").on(t.familyId, t.createdAt.desc()),
    check("family_invitations_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      "family_invitations_acceptance_consistent",
      sql`(${t.acceptedBy} IS NULL) = (${t.acceptedAt} IS NULL)`,
    ),
    check(
      "family_invitations_not_accepted_and_revoked",
      sql`${t.acceptedAt} IS NULL OR ${t.revokedAt} IS NULL`,
    ),
  ],
);

export type Family = typeof families.$inferSelect;
export type FamilyMember = typeof familyMembers.$inferSelect;
export type FamilyInvitation = typeof familyInvitations.$inferSelect;
