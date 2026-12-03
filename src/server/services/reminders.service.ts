import "server-only";

import { z } from "zod";

import { localParts, REMINDER_TITLE_MAX } from "@/lib/calendar";
import { AppError } from "@/lib/errors/app-error";
import { addDays } from "@/lib/inventory";
import { OVERDUE_REMINDER_TIMES, todayIn, zonedToUtc } from "@/lib/tasks";
import type { Database, DbExecutor } from "@/server/db/client";
import type { Family, Reminder, ReminderStatus } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import {
  findReminderById,
  insertReminder,
  listReminders,
  updateReminder,
} from "@/server/repositories/calendar.repository";
import {
  cancelPendingNotifications,
  enqueueNotifications,
} from "@/server/repositories/tasks.repository";

import { requireFamilyMembership } from "./families.service";

// Standalone personal reminders: visible to and delivered to their author only.

const reminderFields = {
  title: z.string().trim().min(1).max(REMINDER_TITLE_MAX),
  // Wall-clock date and time in the family's time zone.
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
};

export const createReminderSchema = z.object(reminderFields).strict();
export const updateReminderSchema = z
  .object({ ...reminderFields, version: z.number().int().positive() })
  .strict();

export type ReminderDto = {
  id: string;
  title: string;
  remindAt: string;
  date: string;
  time: string;
  status: ReminderStatus;
  version: number;
};

function toDto(reminder: Reminder, timeZone: string): ReminderDto {
  const local = localParts(reminder.remindAt, timeZone);
  return {
    id: reminder.id,
    title: reminder.title,
    remindAt: reminder.remindAt.toISOString(),
    date: local.date,
    time: local.time,
    status: reminder.status,
    version: reminder.version,
  };
}

function remindAtOf(input: { date: string; time: string }, family: Family, now = new Date()) {
  const remindAt = zonedToUtc(input.date, input.time, family.timezone);
  if (remindAt.getTime() <= now.getTime()) {
    throw new AppError("UNPROCESSABLE", "REMINDER_IN_PAST", {
      details: [{ reason: "REMINDER_IN_PAST" }],
    });
  }
  return remindAt;
}

async function schedule(db: DbExecutor, reminder: Reminder) {
  await cancelPendingNotifications(db, {
    subjectType: "reminder",
    subjectId: reminder.id,
    eventType: "REMINDER",
  });
  if (reminder.status !== "ACTIVE") return;
  await enqueueNotifications(db, [
    {
      familyId: reminder.familyId,
      recipientUserId: reminder.userId,
      eventType: "REMINDER",
      subjectType: "reminder",
      subjectId: reminder.id,
      payload: { reminderId: reminder.id },
      idempotencyKey: `reminder:${reminder.id}:${reminder.remindAt.toISOString()}`,
      nextAttemptAt: reminder.remindAt,
    },
  ]);
}

async function signal(db: DbExecutor, reminder: Reminder, op: "created" | "updated" | "deleted") {
  await notifyFamily(db, {
    familyId: reminder.familyId,
    entity: "reminder",
    id: reminder.id,
    op,
    userId: reminder.userId,
  });
}

// Other users' reminders are reported as missing.
async function loadOwnReminder(db: DbExecutor, userId: string, reminderId: string) {
  const reminder = await findReminderById(db, reminderId);
  if (!reminder || reminder.userId !== userId || reminder.status === "CANCELLED") {
    throw new AppError("NOT_FOUND", "Reminder not found");
  }
  const family = await requireFamilyMembership(db, userId, reminder.familyId);
  return { reminder, family };
}

export async function getReminders(db: DbExecutor, userId: string, familyId: string) {
  const family = await requireFamilyMembership(db, userId, familyId);
  return (await listReminders(db, familyId, userId)).map((row) => toDto(row, family.timezone));
}

export async function createReminder(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createReminderSchema>,
): Promise<ReminderDto> {
  return db.transaction(async (tx) => {
    const family = await requireFamilyMembership(tx, userId, familyId);
    const reminder = await insertReminder(tx, {
      familyId,
      userId,
      title: input.title,
      remindAt: remindAtOf(input, family),
    });
    await schedule(tx, reminder);
    await signal(tx, reminder, "created");
    return toDto(reminder, family.timezone);
  });
}

export async function changeReminder(
  db: Database,
  userId: string,
  reminderId: string,
  input: z.infer<typeof updateReminderSchema>,
): Promise<ReminderDto> {
  return db.transaction(async (tx) => {
    const { family } = await loadOwnReminder(tx, userId, reminderId);
    const updated = await updateReminder(tx, {
      reminderId,
      userId,
      version: input.version,
      // Editing a delivered reminder schedules it again.
      patch: { title: input.title, remindAt: remindAtOf(input, family), status: "ACTIVE" },
    });
    if (!updated) throw new AppError("CONFLICT", "Reminder was changed");
    await schedule(tx, updated);
    await signal(tx, updated, "updated");
    return toDto(updated, family.timezone);
  });
}

export async function removeReminder(db: Database, userId: string, reminderId: string) {
  await db.transaction(async (tx) => {
    await loadOwnReminder(tx, userId, reminderId);
    const updated = await updateReminder(tx, {
      reminderId,
      userId,
      patch: { status: "CANCELLED" },
    });
    if (updated) {
      await schedule(tx, updated);
      await signal(tx, updated, "deleted");
    }
  });
}

// «Отложить» pressed on a delivered reminder (Phase 12C): it fires again in an
// hour or tomorrow morning.
export async function snoozeReminder(
  db: Database,
  userId: string,
  reminderId: string,
  choice: "HOUR" | "TOMORROW",
  now: Date = new Date(),
): Promise<{ title: string; until: Date; timeZone: string }> {
  return db.transaction(async (tx) => {
    const { family } = await loadOwnReminder(tx, userId, reminderId);
    const until =
      choice === "HOUR"
        ? new Date(now.getTime() + 60 * 60_000)
        : zonedToUtc(
            addDays(todayIn(family.timezone, now), 1),
            OVERDUE_REMINDER_TIMES[0] ?? "09:00",
            family.timezone,
          );
    const updated = await updateReminder(tx, {
      reminderId,
      userId,
      patch: { remindAt: until, status: "ACTIVE" },
    });
    if (!updated) throw new AppError("NOT_FOUND", "Reminder not found");
    await schedule(tx, updated);
    await signal(tx, updated, "updated");
    return { title: updated.title, until, timeZone: family.timezone };
  });
}

// «Готово» pressed on a delivered reminder: nothing changes, the reminder
// just has to be the user's own.
export async function acknowledgeReminder(
  db: DbExecutor,
  userId: string,
  reminderId: string,
): Promise<{ title: string }> {
  const { reminder } = await loadOwnReminder(db, userId, reminderId);
  return { title: reminder.title };
}
