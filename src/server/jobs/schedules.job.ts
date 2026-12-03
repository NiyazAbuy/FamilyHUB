import "server-only";

import { addDays } from "@/lib/inventory";
import { dueSlot, shortClock } from "@/lib/notifications";
import { OVERDUE_REMINDER_TIMES, todayIn } from "@/lib/tasks";
import type { Database } from "@/server/db/client";
import {
  insertOutboxIfAbsent,
  listDigestRecipients,
  listOpenRemindedTasksDueBefore,
  listUnscheduledBirthdays,
} from "@/server/repositories/notification-jobs.repository";
import { listAssigneeIds } from "@/server/repositories/tasks.repository";
import { scheduleEventReminders } from "@/server/services/events.service";

import type { JobResult } from "./notifications.job";

// Notifications that follow the clock rather than a user action (Phase 12C).
// Each slot has its own idempotency key and is inserted only if absent, so
// every worker tick may run this and a slot is never sent twice.

// A task still open after its due day reminds its assignees (or its creator)
// every day at OVERDUE_REMINDER_TIMES until it is closed.
async function enqueueOverdueReminders(db: Database, now: Date): Promise<number> {
  // UTC tomorrow is later than any family's local today.
  const candidates = await listOpenRemindedTasksDueBefore(
    db,
    addDays(now.toISOString().slice(0, 10), 1),
  );
  let queued = 0;
  for (const { task, timeZone } of candidates) {
    if (!task.dueDate || task.dueDate >= todayIn(timeZone, now)) continue;
    const slot = dueSlot(now, timeZone, OVERDUE_REMINDER_TIMES);
    if (!slot) continue;
    const assignees = await listAssigneeIds(db, task.id);
    const recipients = assignees.length > 0 ? assignees : [task.creatorId];
    queued += await insertOutboxIfAbsent(
      db,
      recipients.map((userId) => ({
        familyId: task.familyId,
        recipientUserId: userId,
        eventType: "TASK_OVERDUE" as const,
        subjectType: "task",
        subjectId: task.id,
        payload: { taskId: task.id },
        idempotencyKey: `task_overdue:${task.id}:${userId}:${slot.date}T${slot.time}`,
        nextAttemptAt: slot.at,
      })),
    );
  }
  return queued;
}

// The morning summary at each member's chosen time, once a day per family.
async function enqueueDigests(db: Database, now: Date): Promise<number> {
  let queued = 0;
  for (const recipient of await listDigestRecipients(db)) {
    const slot = dueSlot(now, recipient.timeZone, [shortClock(recipient.digestTime)]);
    if (!slot) continue;
    queued += await insertOutboxIfAbsent(db, [
      {
        familyId: recipient.familyId,
        recipientUserId: recipient.userId,
        eventType: "DAILY_DIGEST",
        subjectType: "family",
        subjectId: recipient.familyId,
        payload: { familyId: recipient.familyId, date: slot.date },
        idempotencyKey: `digest:${recipient.userId}:${recipient.familyId}:${slot.date}`,
        nextAttemptAt: slot.at,
      },
    ]);
  }
  return queued;
}

export async function processScheduledNotifications(
  db: Database,
  now: Date = new Date(),
): Promise<JobResult> {
  const overdue = await enqueueOverdueReminders(db, now);
  const digests = await enqueueDigests(db, now);
  return { processed: overdue + digests };
}

// Birthday reminders added by the Phase 12C migration get their first time.
export async function scheduleBirthdayReminders(
  db: Database,
  now: Date = new Date(),
): Promise<JobResult> {
  const birthdays = await listUnscheduledBirthdays(db);
  for (const event of birthdays) {
    await scheduleEventReminders(db, event, now);
  }
  return { processed: birthdays.length };
}
