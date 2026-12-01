import "server-only";

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  eventExceptions,
  eventParticipants,
  eventReminders,
  events,
  notifications,
  reminders,
  users,
  type Event,
  type EventException,
  type EventReminder,
  type Notification,
  type Reminder,
} from "@/server/db/schema";

// Data access only. Services verify membership and visibility.

function visibleTo(userId: string) {
  return or(eq(events.visibility, "FAMILY"), eq(events.createdBy, userId));
}

// ---------------------------------------------------------------- events

export type EventInsert = typeof events.$inferInsert;
export type EventPatch = Partial<
  Pick<
    Event,
    | "title"
    | "description"
    | "visibility"
    | "kind"
    | "allDay"
    | "startAt"
    | "endAt"
    | "startDate"
    | "endDate"
    | "timezone"
    | "rrule"
    | "birthYear"
  >
>;

export async function insertEvent(db: DbExecutor, values: EventInsert): Promise<Event> {
  const [event] = await db.insert(events).values(values).returning();
  if (!event) throw new Error("Event insert returned no row");
  return event;
}

export async function findEventById(db: DbExecutor, eventId: string): Promise<Event | null> {
  const [event] = await db
    .select()
    .from(events)
    .where(and(eq(events.id, eventId), isNull(events.deletedAt)))
    .limit(1);
  return event ?? null;
}

export async function lockEvent(db: DbExecutor, familyId: string, eventId: string) {
  const [event] = await db
    .select()
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.familyId, familyId), isNull(events.deletedAt)))
    .for("update")
    .limit(1);
  return event ?? null;
}

export async function updateEvent(
  db: DbExecutor,
  input: { familyId: string; eventId: string; version?: number; patch: EventPatch },
): Promise<Event | null> {
  const [event] = await db
    .update(events)
    .set({ ...input.patch, version: sql`${events.version} + 1` })
    .where(
      and(
        eq(events.id, input.eventId),
        eq(events.familyId, input.familyId),
        isNull(events.deletedAt),
        input.version === undefined ? undefined : eq(events.version, input.version),
      ),
    )
    .returning();
  return event ?? null;
}

export async function softDeleteEvent(db: DbExecutor, familyId: string, eventId: string) {
  await db
    .update(events)
    .set({ deletedAt: sql`now()`, version: sql`${events.version} + 1` })
    .where(and(eq(events.id, eventId), eq(events.familyId, familyId), isNull(events.deletedAt)));
}

// Events that may have occurrences in [fromDate, toDate]: every recurring
// series, plus single events overlapping the range (instants bound timed ones).
export async function listEventsForRange(
  db: DbExecutor,
  input: {
    familyId: string;
    userId: string;
    fromDate: string;
    toDate: string;
    fromInstant: Date;
    toInstant: Date;
  },
): Promise<Event[]> {
  return db
    .select()
    .from(events)
    .where(
      and(
        eq(events.familyId, input.familyId),
        isNull(events.deletedAt),
        visibleTo(input.userId),
        or(
          isNotNull(events.rrule),
          and(
            eq(events.allDay, true),
            lte(events.startDate, input.toDate),
            gte(events.endDate, input.fromDate),
          ),
          and(
            eq(events.allDay, false),
            lte(events.startAt, input.toInstant),
            gte(events.endAt, input.fromInstant),
          ),
        ),
      ),
    )
    .orderBy(asc(events.createdAt));
}

// ---------------------------------------------------------------- participants

export type ParticipantRow = {
  eventId: string;
  userId: string;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
};

export async function listParticipants(db: DbExecutor, eventIds: string[]) {
  if (eventIds.length === 0) return [] as ParticipantRow[];
  return db
    .select({
      eventId: eventParticipants.eventId,
      userId: eventParticipants.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(eventParticipants)
    .innerJoin(users, eq(users.id, eventParticipants.userId))
    .where(inArray(eventParticipants.eventId, eventIds))
    .orderBy(asc(eventParticipants.createdAt));
}

export async function replaceParticipants(
  db: DbExecutor,
  input: { familyId: string; eventId: string; userIds: string[] },
) {
  await db.delete(eventParticipants).where(eq(eventParticipants.eventId, input.eventId));
  if (input.userIds.length === 0) return;
  await db
    .insert(eventParticipants)
    .values(
      input.userIds.map((userId) => ({ familyId: input.familyId, eventId: input.eventId, userId })),
    );
}

// ---------------------------------------------------------------- exceptions

export async function listExceptions(
  db: DbExecutor,
  eventIds: string[],
): Promise<EventException[]> {
  if (eventIds.length === 0) return [];
  return db.select().from(eventExceptions).where(inArray(eventExceptions.eventId, eventIds));
}

export type ExceptionValues = Pick<
  EventException,
  "cancelled" | "title" | "description" | "startAt" | "endAt" | "startDate" | "endDate"
>;

export async function upsertException(
  db: DbExecutor,
  input: { familyId: string; eventId: string; occurrenceDate: string; values: ExceptionValues },
) {
  await db
    .insert(eventExceptions)
    .values({
      familyId: input.familyId,
      eventId: input.eventId,
      occurrenceDate: input.occurrenceDate,
      ...input.values,
    })
    .onConflictDoUpdate({
      target: [eventExceptions.eventId, eventExceptions.occurrenceDate],
      set: input.values,
    });
}

// Removes exceptions on or after a date (all of them when `fromDate` is null).
export async function deleteExceptions(
  db: DbExecutor,
  eventId: string,
  fromDate: string | null = null,
) {
  await db
    .delete(eventExceptions)
    .where(
      and(
        eq(eventExceptions.eventId, eventId),
        fromDate ? gte(eventExceptions.occurrenceDate, fromDate) : undefined,
      ),
    );
}

// ---------------------------------------------------------------- event reminders

export async function listEventReminders(
  db: DbExecutor,
  eventIds: string[],
): Promise<EventReminder[]> {
  if (eventIds.length === 0) return [];
  return db
    .select()
    .from(eventReminders)
    .where(inArray(eventReminders.eventId, eventIds))
    .orderBy(asc(eventReminders.offsetMinutes));
}

export async function replaceEventReminders(
  db: DbExecutor,
  input: { familyId: string; eventId: string; offsets: number[] },
) {
  await db.delete(eventReminders).where(eq(eventReminders.eventId, input.eventId));
  if (input.offsets.length === 0) return;
  await db.insert(eventReminders).values(
    input.offsets.map((offsetMinutes) => ({
      familyId: input.familyId,
      eventId: input.eventId,
      offsetMinutes,
    })),
  );
}

export async function setReminderSchedule(
  db: DbExecutor,
  reminderId: string,
  next: { occurrenceDate: string; fireAt: Date } | null,
) {
  await db
    .update(eventReminders)
    .set({
      nextOccurrenceDate: next?.occurrenceDate ?? null,
      nextFireAt: next?.fireAt ?? null,
    })
    .where(eq(eventReminders.id, reminderId));
}

// Claims one due reminder; SKIP LOCKED lets several workers run safely.
export async function claimDueEventReminder(
  db: DbExecutor,
  now: Date,
): Promise<EventReminder | null> {
  const [reminder] = await db
    .select()
    .from(eventReminders)
    .where(and(isNotNull(eventReminders.nextFireAt), lte(eventReminders.nextFireAt, now)))
    .orderBy(asc(eventReminders.nextFireAt))
    .for("update", { skipLocked: true })
    .limit(1);
  return reminder ?? null;
}

// ---------------------------------------------------------------- standalone reminders

export async function insertReminder(
  db: DbExecutor,
  values: { familyId: string; userId: string; title: string; remindAt: Date },
): Promise<Reminder> {
  const [reminder] = await db.insert(reminders).values(values).returning();
  if (!reminder) throw new Error("Reminder insert returned no row");
  return reminder;
}

export async function findReminderById(db: DbExecutor, reminderId: string) {
  const [reminder] = await db.select().from(reminders).where(eq(reminders.id, reminderId)).limit(1);
  return reminder ?? null;
}

export async function updateReminder(
  db: DbExecutor,
  input: {
    reminderId: string;
    userId: string;
    version?: number;
    patch: Partial<Pick<Reminder, "title" | "remindAt" | "status">>;
  },
) {
  const [reminder] = await db
    .update(reminders)
    .set({ ...input.patch, version: sql`${reminders.version} + 1` })
    .where(
      and(
        eq(reminders.id, input.reminderId),
        eq(reminders.userId, input.userId),
        input.version === undefined ? undefined : eq(reminders.version, input.version),
      ),
    )
    .returning();
  return reminder ?? null;
}

export async function listReminders(db: DbExecutor, familyId: string, userId: string) {
  return db
    .select()
    .from(reminders)
    .where(
      and(
        eq(reminders.familyId, familyId),
        eq(reminders.userId, userId),
        inArray(reminders.status, ["ACTIVE", "SENT"]),
      ),
    )
    .orderBy(sql`${reminders.status} = 'SENT'`, asc(reminders.remindAt))
    .limit(200);
}

// ---------------------------------------------------------------- notifications

export async function insertNotification(
  db: DbExecutor,
  values: typeof notifications.$inferInsert,
): Promise<Notification | null> {
  const [row] = await db
    .insert(notifications)
    .values(values)
    .onConflictDoNothing({ target: notifications.outboxId })
    .returning();
  return row ?? null;
}

export async function listNotifications(db: DbExecutor, userId: string, limit: number) {
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
}

export async function countUnread(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.total ?? 0;
}

export async function markNotificationsRead(db: DbExecutor, userId: string, ids: string[] | null) {
  await db
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids ? inArray(notifications.id, ids) : undefined,
      ),
    );
}
