import "server-only";

import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import { TASK_VISIBILITIES, type TaskVisibility } from "@/lib/tasks";
import type { Database, DbExecutor } from "@/server/db/client";
import { noteTags, notes, users, type Note } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { escapeLike } from "@/server/repositories/shopping.repository";

import { requireFamilyMembership } from "./families.service";

export const NOTE_TITLE_MAX = 200;
export const NOTE_CONTENT_MAX = 20000;
const TAG_MAX = 40;
const TAGS_PER_NOTE = 10;

// ---------------------------------------------------------------- schemas

// Case-insensitive unique tags without a leading "#", keeping the first spelling.
export function normalizeTags(tags: string[]): string[] {
  const seen = new Map<string, string>();
  for (const tag of tags) {
    const clean = tag.trim().replace(/^#/, "").replace(/\s+/g, " ").slice(0, TAG_MAX);
    if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
  }
  return [...seen.values()].slice(0, TAGS_PER_NOTE);
}

const tagsSchema = z
  .array(z.string().trim().min(1).max(TAG_MAX))
  .max(TAGS_PER_NOTE)
  .transform(normalizeTags);

const noteFields = {
  title: z.string().trim().min(1).max(NOTE_TITLE_MAX),
  content: z.string().max(NOTE_CONTENT_MAX).default(""),
  visibility: z.enum(TASK_VISIBILITIES).default("FAMILY"),
  isPinned: z.boolean().default(false),
  tags: tagsSchema.default([]),
};

export const createNoteSchema = z.object(noteFields).strict();
export const updateNoteSchema = z
  .object({
    version: z.number().int().positive(),
    title: noteFields.title.optional(),
    content: z.string().max(NOTE_CONTENT_MAX).optional(),
    visibility: z.enum(TASK_VISIBILITIES).optional(),
    isPinned: z.boolean().optional(),
    tags: tagsSchema.optional(),
  })
  .strict();
export const noteQuerySchema = z.object({
  query: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(TAG_MAX).optional(),
  view: z.enum(["all", "family", "private"]).default("all"),
});

// ---------------------------------------------------------------- DTOs

export type NoteSummaryDto = {
  id: string;
  title: string;
  excerpt: string;
  visibility: TaskVisibility;
  isPinned: boolean;
  tags: string[];
  ownerName: string;
  mine: boolean;
  updatedAt: string;
};

export type NoteDto = NoteSummaryDto & {
  familyId: string;
  content: string;
  version: number;
  createdAt: string;
};

function personName(row: {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}) {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "";
}

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

// A family note, or the user's own private note.
function visibleTo(userId: string) {
  return or(eq(notes.visibility, "FAMILY"), eq(notes.ownerId, userId));
}

async function tagsFor(db: DbExecutor, noteIds: string[]) {
  if (noteIds.length === 0) return new Map<string, string[]>();
  const rows = await db
    .select({ noteId: noteTags.noteId, tag: noteTags.tag })
    .from(noteTags)
    .where(inArray(noteTags.noteId, noteIds))
    .orderBy(asc(sql`lower(${noteTags.tag})`));
  const map = new Map<string, string[]>();
  for (const row of rows) map.set(row.noteId, [...(map.get(row.noteId) ?? []), row.tag]);
  return map;
}

async function replaceTags(db: DbExecutor, note: Note, input: string[]) {
  const tags = normalizeTags(input);
  await db.delete(noteTags).where(eq(noteTags.noteId, note.id));
  if (tags.length > 0) {
    await db
      .insert(noteTags)
      .values(tags.map((tag) => ({ familyId: note.familyId, noteId: note.id, tag })));
  }
}

// Private notes reach their owner only; their contents are never logged.
async function afterChange(
  db: DbExecutor,
  note: Note,
  userId: string,
  action: "note.created" | "note.updated" | "note.deleted" | null,
) {
  await notifyFamily(db, {
    familyId: note.familyId,
    entity: "note",
    id: note.id,
    op: action === "note.deleted" ? "deleted" : "updated",
    ...(note.visibility === "PRIVATE" ? { userId: note.ownerId } : {}),
  });
  if (action && note.visibility === "FAMILY") {
    await logActivity(db, {
      familyId: note.familyId,
      userId,
      action,
      entityId: note.id,
      metadata: { title: note.title },
    });
  }
}

async function loadNoteForMember(db: DbExecutor, userId: string, noteId: string, lock = false) {
  const query = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, noteId), isNull(notes.deletedAt)))
    .limit(1);
  const [note] = lock ? await query.for("update") : await query;
  if (!note) throw new AppError("NOT_FOUND", "Note not found");
  await requireFamilyMembership(db, userId, note.familyId);
  // Someone else's private note looks like a missing one.
  if (note.visibility === "PRIVATE" && note.ownerId !== userId) {
    throw new AppError("NOT_FOUND", "Note not found");
  }
  return note;
}

// ---------------------------------------------------------------- queries

export async function getNotes(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query: z.infer<typeof noteQuerySchema>,
): Promise<{ notes: NoteSummaryDto[]; tags: string[] }> {
  await requireFamilyMembership(db, userId, familyId);
  const search = query.query ? `%${escapeLike(query.query)}%` : null;
  const tagged = query.tag
    ? sql`EXISTS (SELECT 1 FROM ${noteTags} WHERE ${noteTags.noteId} = ${notes.id} AND lower(${noteTags.tag}) = lower(${query.tag}))`
    : undefined;
  const rows = await db
    .select({
      note: notes,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(notes)
    .innerJoin(users, eq(users.id, notes.ownerId))
    .where(
      and(
        eq(notes.familyId, familyId),
        isNull(notes.deletedAt),
        visibleTo(userId),
        query.view === "family" ? eq(notes.visibility, "FAMILY") : undefined,
        query.view === "private" ? eq(notes.visibility, "PRIVATE") : undefined,
        search
          ? or(
              ilike(notes.title, search),
              ilike(notes.content, search),
              sql`EXISTS (SELECT 1 FROM ${noteTags} WHERE ${noteTags.noteId} = ${notes.id} AND ${noteTags.tag} ILIKE ${search})`,
            )
          : undefined,
        tagged,
      ),
    )
    .orderBy(desc(notes.isPinned), desc(notes.updatedAt))
    .limit(300);

  const tags = await tagsFor(
    db,
    rows.map((row) => row.note.id),
  );
  // Tags of every note the user can see, for the filter.
  const allTags = await db
    .selectDistinct({ tag: sql<string>`lower(${noteTags.tag})` })
    .from(noteTags)
    .innerJoin(notes, eq(notes.id, noteTags.noteId))
    .where(and(eq(notes.familyId, familyId), isNull(notes.deletedAt), visibleTo(userId)))
    .orderBy(sql`lower(${noteTags.tag})`)
    .limit(100);

  return {
    notes: rows.map(({ note, ...owner }) => ({
      id: note.id,
      title: note.title,
      excerpt: note.content.slice(0, 200),
      visibility: note.visibility,
      isPinned: note.isPinned,
      tags: tags.get(note.id) ?? [],
      ownerName: personName(owner),
      mine: note.ownerId === userId,
      updatedAt: note.updatedAt.toISOString(),
    })),
    tags: allTags.map((row) => row.tag),
  };
}

export async function getNote(db: DbExecutor, userId: string, noteId: string): Promise<NoteDto> {
  const note = await loadNoteForMember(db, userId, noteId);
  const [owner] = await db.select().from(users).where(eq(users.id, note.ownerId)).limit(1);
  const tags = await tagsFor(db, [note.id]);
  return {
    id: note.id,
    familyId: note.familyId,
    title: note.title,
    content: note.content,
    excerpt: note.content.slice(0, 200),
    visibility: note.visibility,
    isPinned: note.isPinned,
    tags: tags.get(note.id) ?? [],
    ownerName: owner ? personName(owner) : "",
    mine: note.ownerId === userId,
    version: note.version,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------- commands

export async function createNote(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createNoteSchema>,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await requireFamilyMembership(tx, userId, familyId);
    const [note] = await tx
      .insert(notes)
      .values({
        familyId,
        ownerId: userId,
        visibility: input.visibility,
        title: input.title,
        content: input.content,
        isPinned: input.isPinned,
      })
      .returning();
    if (!note) throw new Error("Note insert returned no row");
    await replaceTags(tx, note, input.tags);
    await afterChange(tx, note, userId, "note.created");
    return { id: note.id };
  });
}

export async function changeNote(
  db: Database,
  userId: string,
  noteId: string,
  input: z.infer<typeof updateNoteSchema>,
): Promise<{ version: number }> {
  return db.transaction(async (tx) => {
    const note = await loadNoteForMember(tx, userId, noteId, true);
    const { version, tags, ...fields } = input;
    // Only the author decides who sees a note (a family note becoming
    // private would disappear for everyone else).
    if (fields.visibility && fields.visibility !== note.visibility && note.ownerId !== userId) {
      throw unprocessable("ONLY_OWNER_CAN_CHANGE_VISIBILITY");
    }
    const [updated] = await tx
      .update(notes)
      .set({ ...fields, version: sql`${notes.version} + 1` })
      .where(and(eq(notes.id, noteId), eq(notes.version, version), isNull(notes.deletedAt)))
      .returning();
    if (!updated) throw new AppError("CONFLICT", "Note was changed by someone else");
    if (tags) await replaceTags(tx, updated, tags);
    if (updated.visibility !== note.visibility) {
      // Tell the family that a note appeared or disappeared.
      await notifyFamily(tx, {
        familyId: note.familyId,
        entity: "note",
        id: note.id,
        op: "updated",
      });
    }
    const changedContent =
      fields.title !== undefined || fields.content !== undefined || tags !== undefined;
    await afterChange(
      tx,
      updated,
      userId,
      note.visibility === "PRIVATE" && updated.visibility === "FAMILY"
        ? "note.created"
        : changedContent
          ? "note.updated"
          : null,
    );
    return { version: updated.version };
  });
}

export async function removeNote(db: Database, userId: string, noteId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const note = await loadNoteForMember(tx, userId, noteId, true);
    await tx
      .update(notes)
      .set({ deletedAt: sql`now()`, version: sql`${notes.version} + 1` })
      .where(eq(notes.id, noteId));
    await afterChange(tx, note, userId, "note.deleted");
  });
}

// Dashboard: pinned notes visible to the user.
export async function countNotes(db: DbExecutor, userId: string, familyId: string) {
  await requireFamilyMembership(db, userId, familyId);
  const [row] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(notes)
    .where(and(eq(notes.familyId, familyId), isNull(notes.deletedAt), visibleTo(userId)));
  return row?.total ?? 0;
}
