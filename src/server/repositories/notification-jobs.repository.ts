import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/server/db/client";
import {
  eventReminders,
  events,
  familyMembers,
  families,
  notificationOutbox,
  shoppingItems,
  taskReminderSnoozes,
  tasks,
  userSettings,
  type Event,
  type Task,
  type UserSettings,
} from "@/server/db/schema";

// Queries of the scheduled notification jobs (Phase 12C). They run in the
// worker without a session; every result is re-checked against membership and
// visibility when the message is built (notifications.job.ts).

type OutboxInsert = typeof notificationOutbox.$inferInsert;

// ---------------------------------------------------------------- settings

export async function findNotificationSettings(
  db: DbExecutor,
  userId: string,
): Promise<UserSettings | null> {
  const [row] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------- tasks

// Open tasks with reminders whose due date is before `beforeDate` (UTC dates
// are a little wider than any family's local today; callers filter by the
// family's time zone).
export async function listOpenRemindedTasksDueBefore(
  db: DbExecutor,
  beforeDate: string,
): Promise<{ task: Task; timeZone: string }[]> {
  return db
    .select({ task: tasks, timeZone: families.timezone })
    .from(tasks)
    .innerJoin(families, eq(families.id, tasks.familyId))
    .where(
      and(
        isNull(tasks.deletedAt),
        isNull(families.deletedAt),
        eq(tasks.remind, true),
        inArray(tasks.status, ["NEW", "IN_PROGRESS"]),
        isNotNull(tasks.dueDate),
        lt(tasks.dueDate, beforeDate),
      ),
    )
    .orderBy(asc(tasks.dueDate));
}

export async function findSnooze(db: DbExecutor, taskId: string, userId: string) {
  const [row] = await db
    .select()
    .from(taskReminderSnoozes)
    .where(and(eq(taskReminderSnoozes.taskId, taskId), eq(taskReminderSnoozes.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function upsertSnooze(
  db: DbExecutor,
  values: { familyId: string; taskId: string; userId: string; until: Date },
) {
  await db
    .insert(taskReminderSnoozes)
    .values(values)
    .onConflictDoUpdate({
      target: [taskReminderSnoozes.taskId, taskReminderSnoozes.userId],
      set: { until: values.until, updatedAt: new Date() },
    });
}

// ---------------------------------------------------------------- digest

export type DigestRecipient = {
  userId: string;
  familyId: string;
  timeZone: string;
  digestTime: string;
};

export async function listDigestRecipients(db: DbExecutor): Promise<DigestRecipient[]> {
  return db
    .select({
      userId: familyMembers.userId,
      familyId: families.id,
      timeZone: families.timezone,
      digestTime: userSettings.digestTime,
    })
    .from(familyMembers)
    .innerJoin(families, eq(families.id, familyMembers.familyId))
    .innerJoin(userSettings, eq(userSettings.userId, familyMembers.userId))
    .where(
      and(
        isNull(familyMembers.leftAt),
        isNull(families.deletedAt),
        eq(userSettings.digestEnabled, true),
      ),
    );
}

// ---------------------------------------------------------------- birthdays

// Birthdays whose reminders have no next time yet (added by the Phase 12C
// migration). A yearly event always has a next occurrence.
export async function listUnscheduledBirthdays(db: DbExecutor, limit = 50): Promise<Event[]> {
  return db
    .selectDistinct({ event: events })
    .from(events)
    .innerJoin(eventReminders, eq(eventReminders.eventId, events.id))
    .where(
      and(eq(events.kind, "BIRTHDAY"), isNull(events.deletedAt), isNull(eventReminders.nextFireAt)),
    )
    .limit(limit)
    .then((rows) => rows.map((row) => row.event));
}

// ---------------------------------------------------------------- shopping

// Inserts outbox events, skipping any that already exist. Scheduled jobs use
// it so a slot handled once (even if cancelled) is never sent again. For new
// shopping items, the partial unique index turns further inserts into no-ops
// while a collecting message is pending, so the items join that message.
export async function insertOutboxIfAbsent(db: DbExecutor, rows: OutboxInsert[]): Promise<number> {
  if (rows.length === 0) return 0;
  const inserted = await db
    .insert(notificationOutbox)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: notificationOutbox.id });
  return inserted.length;
}

// Items of a list added by others since `since`, still to buy.
export async function listItemsAddedSince(
  db: DbExecutor,
  input: { familyId: string; listId: string; since: Date; until: Date; excludeUserId: string },
) {
  return db
    .select({
      name: shoppingItems.name,
      quantity: shoppingItems.quantity,
      unit: shoppingItems.unit,
      createdBy: shoppingItems.createdBy,
    })
    .from(shoppingItems)
    .where(
      and(
        eq(shoppingItems.familyId, input.familyId),
        eq(shoppingItems.listId, input.listId),
        eq(shoppingItems.status, "ACTIVE"),
        sql`${shoppingItems.createdAt} >= ${input.since.toISOString()}::timestamptz`,
        sql`${shoppingItems.createdAt} <= ${input.until.toISOString()}::timestamptz`,
        ne(shoppingItems.createdBy, input.excludeUserId),
      ),
    )
    .orderBy(asc(shoppingItems.createdAt));
}

export async function listOtherActiveMemberIds(
  db: DbExecutor,
  familyId: string,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ userId: familyMembers.userId })
    .from(familyMembers)
    .where(
      and(
        eq(familyMembers.familyId, familyId),
        isNull(familyMembers.leftAt),
        ne(familyMembers.userId, userId),
      ),
    );
  return rows.map((row) => row.userId);
}

// ---------------------------------------------------------------- outbox

// Quiet hours: the in-app copy is already written; the channels wait until
// `until`. The attempt is not counted. RETRY, not PENDING: a new collecting
// shopping message may already be pending for the same list.
export async function deferOutbox(
  db: DbExecutor,
  id: string,
  until: Date,
  payload?: Record<string, string>,
) {
  await db
    .update(notificationOutbox)
    .set({
      status: "RETRY",
      nextAttemptAt: until,
      lockedAt: null,
      ...(payload
        ? { payload: sql`${notificationOutbox.payload} || ${JSON.stringify(payload)}::jsonb` }
        : {}),
    })
    .where(eq(notificationOutbox.id, id));
}
