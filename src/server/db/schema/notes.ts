import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Relative import: drizzle-kit loads this file without the `@/` path alias.
import type { TaskVisibility } from "../../../lib/tasks";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

// Private notes belong to a family but only their owner can see them.
export const notes = pgTable(
  "notes",
  {
    id: primaryId(),
    familyId: familyRef(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    visibility: text("visibility").$type<TaskVisibility>().notNull().default("FAMILY"),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    isPinned: boolean("is_pinned").notNull().default(false),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("notes_family_id_id_unique").on(t.familyId, t.id),
    index("notes_family_updated_idx").on(t.familyId, t.updatedAt.desc()),
    check("notes_visibility_valid", sql`${t.visibility} IN ('FAMILY', 'PRIVATE')`),
    check("notes_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`),
    check("notes_content_length", sql`length(${t.content}) <= 20000`),
    check("notes_version_positive", sql`${t.version} > 0`),
  ],
);

export const noteTags = pgTable(
  "note_tags",
  {
    id: primaryId(),
    familyId: familyRef(),
    noteId: uuid("note_id").notNull(),
    tag: text("tag").notNull(),
  },
  (t) => [
    foreignKey({
      name: "note_tags_note_fk",
      columns: [t.familyId, t.noteId],
      foreignColumns: [notes.familyId, notes.id],
    }).onDelete("cascade"),
    uniqueIndex("note_tags_note_tag_unique").on(t.noteId, sql`lower(${t.tag})`),
    index("note_tags_family_tag_idx").on(t.familyId, sql`lower(${t.tag})`),
    check("note_tags_tag_valid", sql`btrim(${t.tag}) <> '' AND length(${t.tag}) <= 40`),
  ],
);

// Append-only history of important family actions. The application role
// cannot UPDATE, DELETE or TRUNCATE it (see the custom migration). Metadata
// holds titles of shared records only: never private note contents or secrets.
export const activityLogs = pgTable(
  "activity_logs",
  {
    id: primaryId(),
    familyId: familyRef(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, string>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("activity_logs_family_created_idx").on(t.familyId, t.createdAt.desc()),
    index("activity_logs_entity_idx").on(t.entityType, t.entityId),
  ],
);

export type Note = typeof notes.$inferSelect;
export type ActivityLog = typeof activityLogs.$inferSelect;
