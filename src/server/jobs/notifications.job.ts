import "server-only";

import { localParts } from "@/lib/calendar";
import { isClosedStatus, zonedToUtc } from "@/lib/tasks";
import type { Database, DbExecutor } from "@/server/db/client";
import type { NotificationOutboxRow } from "@/server/db/schema";
import { getLogger } from "@/server/logger";
import { notifyFamily } from "@/server/realtime/notify";
import {
  claimDueEventReminder,
  findEventById,
  findReminderById,
  insertNotification,
  listExceptions,
  setReminderSchedule,
  updateReminder,
} from "@/server/repositories/calendar.repository";
import { findFamilyForMember } from "@/server/repositories/families.repository";
import {
  claimDueOutbox,
  failOutboxAttempt,
  finishOutbox,
} from "@/server/repositories/outbox.repository";
import { enqueueNotifications, findTaskById } from "@/server/repositories/tasks.repository";
import { eventRecipients, nextReminder, resolveOccurrence } from "@/server/services/events.service";

// Background jobs run by the worker process (docs/ARCHITECTURE.md §9). Each
// unit of work is one transaction; rows are claimed with SKIP LOCKED, so any
// number of worker instances can run at once without processing a row twice.

export type JobResult = { processed: number };

// ---------------------------------------------------------------- event reminders

// Turns due event reminders into outbox events and schedules the next one.
export async function processEventReminders(
  db: Database,
  now: Date = new Date(),
  limit = 100,
): Promise<JobResult> {
  let processed = 0;
  for (; processed < limit; processed += 1) {
    const done = await db.transaction(async (tx) => {
      const reminder = await claimDueEventReminder(tx, now);
      if (!reminder?.nextOccurrenceDate || !reminder.nextFireAt) return false;
      const event = await findEventById(tx, reminder.eventId);
      if (!event) {
        await setReminderSchedule(tx, reminder.id, null);
        return true;
      }
      const exceptions = await listExceptions(tx, [event.id]);
      const date = reminder.nextOccurrenceDate;
      const occurrence = resolveOccurrence(
        event,
        date,
        exceptions.find((row) => row.occurrenceDate === date),
      );
      // A reminder for an occurrence that has already started is stale (e.g.
      // the worker was down); skip it rather than notify late.
      const started = occurrence.timing.allDay
        ? localParts(now, event.timezone).date > occurrence.timing.startDate
        : now.getTime() > occurrence.timing.startAt.getTime();
      if (!occurrence.cancelled && !started) {
        const recipients = await eventRecipients(tx, event);
        await enqueueNotifications(
          tx,
          recipients.map((userId) => ({
            familyId: event.familyId,
            recipientUserId: userId,
            eventType: "EVENT_REMINDER" as const,
            subjectType: "event" as const,
            subjectId: event.id,
            payload: { eventId: event.id, occurrenceDate: date },
            idempotencyKey: `event_reminder:${reminder.id}:${userId}:${reminder.nextFireAt?.toISOString()}`,
            nextAttemptAt: now,
          })),
        );
      }
      await setReminderSchedule(
        tx,
        reminder.id,
        nextReminder(event, exceptions, reminder.offsetMinutes, reminder.nextFireAt ?? now),
      );
      return true;
    });
    if (!done) break;
  }
  return { processed };
}

// ---------------------------------------------------------------- outbox delivery

type Content = { title: string; occursAt: Date | null; link: string };

// Reloads the subject at delivery time: deleted or closed subjects and
// recipients who left the family get no notification.
async function buildContent(db: DbExecutor, row: NotificationOutboxRow): Promise<Content | null> {
  if (!row.familyId) return null;
  const family = await findFamilyForMember(db, {
    familyId: row.familyId,
    userId: row.recipientUserId,
  });
  if (!family) return null;
  const payload = row.payload;

  switch (row.eventType) {
    case "TASK_ASSIGNED":
    case "TASK_DUE_SOON": {
      const task = payload.taskId ? await findTaskById(db, payload.taskId) : null;
      if (!task || task.familyId !== family.id) return null;
      if (task.visibility === "PRIVATE" && task.creatorId !== row.recipientUserId) return null;
      if (row.eventType === "TASK_DUE_SOON") {
        if (!task.remind || !task.dueDate || isClosedStatus(task.status)) return null;
      }
      const time = task.dueTime?.slice(0, 5) ?? null;
      const occursAt =
        task.dueDate && time ? zonedToUtc(task.dueDate, time, family.timezone) : null;
      return { title: task.title, occursAt, link: `/tasks/${task.id}` };
    }
    case "EVENT_REMINDER": {
      const event = payload.eventId ? await findEventById(db, payload.eventId) : null;
      const date = payload.occurrenceDate;
      if (!event || !date || event.familyId !== family.id) return null;
      if (event.visibility === "PRIVATE" && event.createdBy !== row.recipientUserId) return null;
      const exceptions = await listExceptions(db, [event.id]);
      const occurrence = resolveOccurrence(
        event,
        date,
        exceptions.find((item) => item.occurrenceDate === date),
      );
      if (occurrence.cancelled) return null;
      return {
        title: occurrence.title,
        occursAt: occurrence.timing.allDay ? null : occurrence.timing.startAt,
        link: `/calendar/events/${event.id}?date=${date}`,
      };
    }
    case "REMINDER": {
      const reminder = payload.reminderId ? await findReminderById(db, payload.reminderId) : null;
      if (!reminder || reminder.status !== "ACTIVE" || reminder.userId !== row.recipientUserId) {
        return null;
      }
      await updateReminder(db, {
        reminderId: reminder.id,
        userId: reminder.userId,
        patch: { status: "SENT" },
      });
      return { title: reminder.title, occursAt: reminder.remindAt, link: "/reminders" };
    }
  }
}

// Delivers due outbox events to the in-app inbox. Telegram and Web Push
// channels are added in Phase 8.
export async function processOutbox(
  db: Database,
  now: Date = new Date(),
  limit = 100,
): Promise<JobResult> {
  let processed = 0;
  for (; processed < limit; processed += 1) {
    let claimedId: string | null = null;
    try {
      const done = await db.transaction(async (tx) => {
        const row = await claimDueOutbox(tx, now);
        if (!row) return false;
        claimedId = row.id;
        const content = await buildContent(tx, row);
        if (!content) {
          await finishOutbox(tx, row.id, "CANCELLED", now);
          return true;
        }
        // Unique outbox_id: a reprocessed event never creates a second row.
        const notification = await insertNotification(tx, {
          userId: row.recipientUserId,
          familyId: row.familyId,
          outboxId: row.id,
          type: row.eventType,
          title: content.title,
          occursAt: content.occursAt,
          link: content.link,
        });
        await finishOutbox(tx, row.id, "SENT", now);
        if (notification && row.familyId) {
          await notifyFamily(tx, {
            familyId: row.familyId,
            entity: "notification",
            id: notification.id,
            op: "created",
            userId: row.recipientUserId,
          });
        }
        return true;
      });
      if (!done) break;
    } catch (error) {
      if (!claimedId) throw error;
      getLogger().warn({ err: error, outboxId: claimedId }, "notification delivery failed");
      await failOutboxAttempt(
        db,
        claimedId,
        error instanceof Error ? error.name : "UNKNOWN_ERROR",
        now,
      );
    }
  }
  return { processed };
}

// Used by tests and the worker: one pass of every job.
export async function runNotificationJobs(db: Database, now: Date = new Date()) {
  const reminders = await processEventReminders(db, now);
  const outbox = await processOutbox(db, now);
  return { reminders: reminders.processed, outbox: outbox.processed };
}
