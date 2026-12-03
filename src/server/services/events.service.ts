import "server-only";

import { z } from "zod";

import {
  ALL_DAY_REMINDER_OFFSETS,
  daysBetween,
  EDIT_SCOPES,
  EVENT_DESCRIPTION_MAX,
  EVENT_KINDS,
  EVENT_RANGE_MAX_DAYS,
  EVENT_REMINDERS_MAX,
  EVENT_TITLE_MAX,
  ageOn,
  localParts,
  occurrenceAfter,
  occurrenceDates,
  occurrenceTiming,
  reminderFireAt,
  spanDays,
  TIMED_REMINDER_OFFSETS,
  type EditScope,
  type EventKind,
  type EventTiming,
} from "@/lib/calendar";
import { AppError } from "@/lib/errors/app-error";
import { addDays } from "@/lib/inventory";
import {
  parseRule,
  serializeRule,
  TASK_VISIBILITIES,
  todayIn,
  zonedToUtc,
  type RecurrenceRule,
  type TaskVisibility,
} from "@/lib/tasks";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import type { Event, EventException, Family } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import {
  deleteExceptions,
  findEventById,
  insertEvent,
  listEventReminders,
  listEventsForRange,
  listExceptions,
  listParticipants,
  lockEvent,
  replaceEventReminders,
  replaceParticipants,
  setReminderSchedule,
  softDeleteEvent,
  updateEvent,
  upsertException,
  type EventPatch,
  type ParticipantRow,
} from "@/server/repositories/calendar.repository";
import { listActiveMembers } from "@/server/repositories/families.repository";
import { cancelPendingNotifications } from "@/server/repositories/tasks.repository";

import { requireFamilyMembership } from "./families.service";
import { recurrenceRuleSchema } from "./tasks.service";

// ---------------------------------------------------------------- schemas

const isoDateSchema = z.iso.date();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const offsetSchema = z.number().int().min(0).max(10080);

// Times are wall-clock values in the family's time zone.
const eventFieldsSchema = z
  .object({
    title: z.string().trim().min(1).max(EVENT_TITLE_MAX),
    description: z.string().trim().max(EVENT_DESCRIPTION_MAX).nullish(),
    kind: z.enum(EVENT_KINDS).default("EVENT"),
    visibility: z.enum(TASK_VISIBILITIES).default("FAMILY"),
    allDay: z.boolean().default(false),
    startDate: isoDateSchema,
    startTime: timeSchema.nullish(),
    endDate: isoDateSchema.nullish(),
    endTime: timeSchema.nullish(),
    participantIds: z.array(uuidSchema).max(20).default([]),
    recurrence: recurrenceRuleSchema.nullish(),
    reminders: z.array(offsetSchema).max(EVENT_REMINDERS_MAX).default([]),
    // Birthdays: show the age when the year of birth is known.
    showAge: z.boolean().default(false),
  })
  .strict();

export const createEventSchema = eventFieldsSchema;

export const updateEventSchema = eventFieldsSchema
  .extend({
    version: z.number().int().positive(),
    scope: z.enum(EDIT_SCOPES).default("ALL"),
    // The occurrence being edited (required for a recurring series).
    occurrenceDate: isoDateSchema.optional(),
  })
  .strict();

export const deleteEventQuerySchema = z.object({
  scope: z.enum(EDIT_SCOPES).default("ALL"),
  occurrenceDate: isoDateSchema.optional(),
});

export const eventRangeSchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine((value) => value.from <= value.to, { message: "from must not be after to" })
  .refine((value) => daysBetween(value.from, value.to) <= EVENT_RANGE_MAX_DAYS, {
    message: "range too long",
  });

export const occurrenceQuerySchema = z.object({ date: isoDateSchema.optional() });

type EventInput = z.infer<typeof eventFieldsSchema>;

// ---------------------------------------------------------------- DTOs

export type OccurrenceDto = {
  eventId: string;
  occurrenceDate: string;
  title: string;
  kind: EventKind;
  visibility: TaskVisibility;
  allDay: boolean;
  // Local dates and times in the family's time zone (end date inclusive).
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  startAt: string | null;
  recurring: boolean;
  age: number | null;
  participants: { userId: string; name: string }[];
};

export type EventDetailDto = OccurrenceDto & {
  familyId: string;
  description: string | null;
  createdBy: string;
  version: number;
  recurrence: RecurrenceRule | null;
  // First occurrence of the series (the form uses it for "all occurrences").
  seriesStartDate: string;
  reminders: number[];
  showAge: boolean;
  today: string;
};

function unprocessable(reason: string): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason }] });
}

function personName(row: Pick<ParticipantRow, "firstName" | "lastName" | "username">) {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "";
}

// ---------------------------------------------------------------- occurrences

export function baseTiming(event: Event): EventTiming {
  if (event.allDay) {
    return { allDay: true, startDate: event.startDate ?? "", endDate: event.endDate ?? "" };
  }
  return {
    allDay: false,
    startAt: event.startAt ?? new Date(0),
    endAt: event.endAt ?? new Date(0),
    timeZone: event.timezone,
  };
}

export function anchorOf(event: Event): string {
  return event.allDay
    ? (event.startDate ?? "")
    : localParts(event.startAt ?? new Date(0), event.timezone).date;
}

// The occurrence to open by default: the next one from today, or the last
// one of a finished series.
export function upcomingOccurrence(event: Event, today: string): string {
  const rule = ruleOf(event);
  const anchor = anchorOf(event);
  const next = occurrenceAfter(rule, anchor, addDays(today, -1));
  if (next) return next;
  if (!rule?.until) return anchor;
  const past = occurrenceDates(rule, anchor, addDays(rule.until, -400), rule.until);
  return past.at(-1) ?? anchor;
}

export function ruleOf(event: Event): RecurrenceRule | null {
  return event.rrule ? parseRule(event.rrule) : null;
}

export type ResolvedOccurrence = {
  date: string;
  timing: EventTiming;
  title: string;
  description: string | null;
  cancelled: boolean;
};

// One occurrence with its exception (moved, renamed or cancelled) applied.
export function resolveOccurrence(
  event: Event,
  date: string,
  exception: EventException | undefined,
): ResolvedOccurrence {
  let timing = occurrenceTiming(baseTiming(event), anchorOf(event), date);
  if (exception?.startDate && exception.endDate && timing.allDay) {
    timing = { allDay: true, startDate: exception.startDate, endDate: exception.endDate };
  } else if (exception?.startAt && exception.endAt && !timing.allDay) {
    timing = { ...timing, startAt: exception.startAt, endAt: exception.endAt };
  }
  return {
    date,
    timing,
    title: exception?.title ?? event.title,
    description: exception?.description ?? event.description,
    cancelled: exception?.cancelled ?? false,
  };
}

function exceptionMap(exceptions: EventException[]) {
  return new Map(exceptions.map((row) => [`${row.eventId}:${row.occurrenceDate}`, row]));
}

function toOccurrenceDto(
  event: Event,
  occurrence: ResolvedOccurrence,
  participants: ParticipantRow[],
  timeZone: string,
): OccurrenceDto {
  const { timing } = occurrence;
  const local = timing.allDay
    ? { startDate: timing.startDate, endDate: timing.endDate, startTime: null, endTime: null }
    : (() => {
        const start = localParts(timing.startAt, timeZone);
        const end = localParts(timing.endAt, timeZone);
        return {
          startDate: start.date,
          endDate: end.date,
          startTime: start.time,
          endTime: end.time,
        };
      })();
  return {
    eventId: event.id,
    occurrenceDate: occurrence.date,
    title: occurrence.title,
    kind: event.kind,
    visibility: event.visibility,
    allDay: event.allDay,
    ...local,
    startAt: timing.allDay ? null : timing.startAt.toISOString(),
    recurring: event.rrule !== null,
    age: event.kind === "BIRTHDAY" ? ageOn(occurrence.date, event.birthYear) : null,
    participants: participants
      .filter((row) => row.eventId === event.id)
      .map((row) => ({ userId: row.userId, name: personName(row) })),
  };
}

function overlaps(dto: OccurrenceDto, from: string, to: string) {
  return dto.startDate <= to && dto.endDate >= from;
}

// ---------------------------------------------------------------- reminders

// The first reminder after `after` for one offset, skipping cancelled
// occurrences; null when the series has no further occurrences.
export function nextReminder(
  event: Event,
  exceptions: EventException[],
  offsetMinutes: number,
  after: Date,
): { occurrenceDate: string; fireAt: Date } | null {
  const rule = ruleOf(event);
  const anchor = anchorOf(event);
  const byDate = exceptionMap(exceptions);
  // Start a little before `after`: the offset is at most a week and an
  // occurrence may last several days.
  const startFrom = addDays(
    localParts(after, event.timezone).date,
    -9 - spanDays(baseTiming(event)),
  );
  let date = occurrenceAfter(rule, anchor, addDays(startFrom, -1));
  for (let guard = 0; date && guard < 1000; guard += 1) {
    const occurrence = resolveOccurrence(event, date, byDate.get(`${event.id}:${date}`));
    if (!occurrence.cancelled) {
      const fireAt = reminderFireAt(occurrence.timing, offsetMinutes, event.timezone);
      if (fireAt.getTime() > after.getTime()) return { occurrenceDate: date, fireAt };
    }
    date = occurrenceAfter(rule, anchor, date);
  }
  return null;
}

// Recomputes when each reminder of the event fires next.
export async function scheduleEventReminders(db: DbExecutor, event: Event, now = new Date()) {
  const [rows, exceptions] = await Promise.all([
    listEventReminders(db, [event.id]),
    listExceptions(db, [event.id]),
  ]);
  for (const row of rows) {
    await setReminderSchedule(
      db,
      row.id,
      event.deletedAt ? null : nextReminder(event, exceptions, row.offsetMinutes, now),
    );
  }
}

// Participants receive reminders; without participants, the creator does,
// except for a family birthday, which the whole family is reminded of.
export async function eventRecipients(db: DbExecutor, event: Event): Promise<string[]> {
  if (event.visibility === "PRIVATE") return [event.createdBy];
  const participants = (await listParticipants(db, [event.id])).map((row) => row.userId);
  if (participants.length > 0) return participants;
  if (event.kind === "BIRTHDAY") {
    return (await listActiveMembers(db, event.familyId)).map((member) => member.userId);
  }
  return [event.createdBy];
}

// ---------------------------------------------------------------- guards

async function loadEventForMember(db: DbExecutor, userId: string, eventId: string) {
  const event = await findEventById(db, eventId);
  if (!event) throw new AppError("NOT_FOUND", "Event not found");
  const family = await requireFamilyMembership(db, userId, event.familyId);
  if (event.visibility === "PRIVATE" && event.createdBy !== userId) {
    throw new AppError("NOT_FOUND", "Event not found");
  }
  return { event, family };
}

async function lockEventForMember(db: DbExecutor, userId: string, eventId: string) {
  const { family } = await loadEventForMember(db, userId, eventId);
  const event = await lockEvent(db, family.id, eventId);
  if (!event) throw new AppError("NOT_FOUND", "Event not found");
  return { event, family };
}

// Family history; private events are never recorded.
async function logEvent(
  db: DbExecutor,
  event: Event,
  userId: string,
  action: "event.created" | "event.updated" | "event.deleted",
  title: string = event.title,
) {
  if (event.visibility === "PRIVATE") return;
  await logActivity(db, {
    familyId: event.familyId,
    userId,
    action,
    entityId: event.id,
    metadata: { title },
  });
}

async function signalEvent(db: DbExecutor, event: Event, op: "created" | "updated" | "deleted") {
  await notifyFamily(db, {
    familyId: event.familyId,
    entity: "event",
    id: event.id,
    op,
    ...(event.visibility === "PRIVATE" ? { userId: event.createdBy } : {}),
  });
}

// ---------------------------------------------------------------- input → columns

type Normalized = {
  patch: Required<EventPatch>;
  participantIds: string[];
  reminders: number[];
};

// Validates an input and converts its wall-clock times with the family time zone.
async function normalize(
  db: DbExecutor,
  input: EventInput,
  family: Family,
  creatorId: string,
): Promise<Normalized> {
  const birthday = input.kind === "BIRTHDAY";
  const allDay = birthday || input.allDay;
  const timeZone = family.timezone;
  let timing: Pick<EventPatch, "startAt" | "endAt" | "startDate" | "endDate">;

  if (allDay) {
    const endDate = birthday ? input.startDate : (input.endDate ?? input.startDate);
    if (endDate < input.startDate) throw unprocessable("END_BEFORE_START");
    timing = { startAt: null, endAt: null, startDate: input.startDate, endDate };
  } else {
    if (!input.startTime) throw unprocessable("START_TIME_REQUIRED");
    const startAt = zonedToUtc(input.startDate, input.startTime, timeZone);
    const endAt =
      input.endTime || input.endDate
        ? zonedToUtc(input.endDate ?? input.startDate, input.endTime ?? input.startTime, timeZone)
        : new Date(startAt.getTime() + 60 * 60_000);
    if (endAt < startAt) throw unprocessable("END_BEFORE_START");
    timing = { startAt, endAt, startDate: null, endDate: null };
  }

  // Birthdays repeat every year.
  const rule: RecurrenceRule | null = birthday
    ? { freq: "YEARLY", interval: 1 }
    : (input.recurrence ?? null);

  const participantIds = [...new Set(input.participantIds)];
  if (input.visibility === "PRIVATE" && participantIds.some((id) => id !== creatorId)) {
    throw unprocessable("PARTICIPANTS_NOT_ALLOWED");
  }
  const members = new Set((await listActiveMembers(db, family.id)).map((m) => m.userId));
  if (participantIds.some((id) => !members.has(id))) throw unprocessable("PARTICIPANT_NOT_MEMBER");

  const allowed: readonly number[] = allDay ? ALL_DAY_REMINDER_OFFSETS : TIMED_REMINDER_OFFSETS;
  const reminders = [...new Set(input.reminders)];
  if (reminders.some((offset) => !allowed.includes(offset))) {
    throw unprocessable("REMINDER_OFFSET_INVALID");
  }

  return {
    patch: {
      title: input.title,
      description: input.description || null,
      visibility: input.visibility,
      kind: input.kind,
      allDay,
      ...timing,
      startAt: timing.startAt ?? null,
      endAt: timing.endAt ?? null,
      startDate: timing.startDate ?? null,
      endDate: timing.endDate ?? null,
      timezone: timeZone,
      rrule: rule ? serializeRule(rule) : null,
      birthYear: birthday && input.showAge ? Number(input.startDate.slice(0, 4)) : null,
    },
    participantIds,
    reminders,
  };
}

// ---------------------------------------------------------------- commands

export async function createEvent(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createEventSchema>,
): Promise<{ id: string; occurrenceDate: string }> {
  return db.transaction(async (tx) => {
    const family = await requireFamilyMembership(tx, userId, familyId);
    const { patch, participantIds, reminders } = await normalize(tx, input, family, userId);
    const event = await insertEvent(tx, { ...patch, familyId, createdBy: userId });
    await replaceParticipants(tx, { familyId, eventId: event.id, userIds: participantIds });
    await replaceEventReminders(tx, { familyId, eventId: event.id, offsets: reminders });
    await scheduleEventReminders(tx, event);
    await signalEvent(tx, event, "created");
    await logEvent(tx, event, userId, "event.created");
    return { id: event.id, occurrenceDate: upcomingOccurrence(event, todayIn(family.timezone)) };
  });
}

function requireOccurrence(event: Event, occurrenceDate: string | undefined): string {
  if (!occurrenceDate) throw unprocessable("OCCURRENCE_REQUIRED");
  const rule = ruleOf(event);
  const anchor = anchorOf(event);
  const exists = occurrenceDates(rule, anchor, occurrenceDate, occurrenceDate).length === 1;
  if (!exists) throw new AppError("NOT_FOUND", "Occurrence not found");
  return occurrenceDate;
}

// Ends a series the day before `occurrenceDate`.
async function endSeriesBefore(db: DbExecutor, event: Event, occurrenceDate: string) {
  const rule = ruleOf(event);
  if (!rule) return;
  await updateEvent(db, {
    familyId: event.familyId,
    eventId: event.id,
    patch: { rrule: serializeRule({ ...rule, until: addDays(occurrenceDate, -1) }) },
  });
  await deleteExceptions(db, event.id, occurrenceDate);
}

// Recurring edits name their scope explicitly (docs/API.md §7):
// THIS_OCCURRENCE stores an exception, THIS_AND_FUTURE splits the series,
// ALL changes the series (shifted by the same number of days as the edited
// occurrence).
export async function changeEvent(
  db: Database,
  userId: string,
  eventId: string,
  input: z.infer<typeof updateEventSchema>,
): Promise<{ id: string; occurrenceDate: string }> {
  return db.transaction(async (tx) => {
    const { event, family } = await lockEventForMember(tx, userId, eventId);
    if (event.version !== input.version) {
      throw new AppError("CONFLICT", "Event was changed by someone else");
    }
    if (
      input.visibility === "PRIVATE" &&
      event.visibility !== "PRIVATE" &&
      event.createdBy !== userId
    ) {
      throw unprocessable("ONLY_CREATOR_CAN_MAKE_PRIVATE");
    }
    const recurring = event.rrule !== null;
    const scope: EditScope = recurring ? input.scope : "ALL";
    const anchor = anchorOf(event);
    const occurrenceDate = recurring ? requireOccurrence(event, input.occurrenceDate) : anchor;
    const { patch, participantIds, reminders } = await normalize(
      tx,
      input,
      family,
      event.createdBy,
    );

    if (scope === "THIS_OCCURRENCE") {
      await upsertException(tx, {
        familyId: family.id,
        eventId: event.id,
        occurrenceDate,
        values: {
          cancelled: false,
          title: patch.title,
          description: patch.description,
          startAt: event.allDay ? null : patch.startAt,
          endAt: event.allDay ? null : patch.endAt,
          startDate: event.allDay ? patch.startDate : null,
          endDate: event.allDay ? patch.endDate : null,
        },
      });
      const updated = await updateEvent(tx, { familyId: family.id, eventId: event.id, patch: {} });
      if (updated) {
        await scheduleEventReminders(tx, updated);
        await signalEvent(tx, updated, "updated");
        await logEvent(tx, updated, userId, "event.updated", patch.title);
      }
      return { id: event.id, occurrenceDate };
    }

    if (scope === "THIS_AND_FUTURE" && occurrenceDate !== anchor) {
      await endSeriesBefore(tx, event, occurrenceDate);
      const ended = await findEventById(tx, event.id);
      const created = await insertEvent(tx, {
        ...patch,
        familyId: family.id,
        createdBy: event.createdBy,
      });
      await replaceParticipants(tx, {
        familyId: family.id,
        eventId: created.id,
        userIds: participantIds,
      });
      await replaceEventReminders(tx, {
        familyId: family.id,
        eventId: created.id,
        offsets: reminders,
      });
      if (ended) await scheduleEventReminders(tx, ended);
      await scheduleEventReminders(tx, created);
      await signalEvent(tx, event, "updated");
      await signalEvent(tx, created, "created");
      await logEvent(tx, created, userId, "event.updated");
      return { id: created.id, occurrenceDate: anchorOf(created) };
    }

    // ALL: the edited occurrence moves by `shift` days; so does the series start.
    const newStart = patch.allDay
      ? (patch.startDate ?? anchor)
      : localParts(patch.startAt ?? new Date(0), family.timezone).date;
    const shift = daysBetween(occurrenceDate, newStart);
    if (recurring) {
      // The series start moves with the edited occurrence; times and length
      // come from the edit.
      const newAnchor = addDays(anchor, shift);
      if (patch.allDay) {
        const length = daysBetween(patch.startDate ?? newStart, patch.endDate ?? newStart);
        patch.startDate = newAnchor;
        patch.endDate = addDays(newAnchor, length);
      } else if (patch.startAt && patch.endAt) {
        const startTime = localParts(patch.startAt, family.timezone).time;
        const duration = patch.endAt.getTime() - patch.startAt.getTime();
        patch.startAt = zonedToUtc(newAnchor, startTime, family.timezone);
        patch.endAt = new Date(patch.startAt.getTime() + duration);
      }
    }
    const timingChanged =
      patch.rrule !== event.rrule ||
      patch.allDay !== event.allDay ||
      patch.startDate !== event.startDate ||
      patch.startAt?.getTime() !== event.startAt?.getTime();
    const updated = await updateEvent(tx, { familyId: family.id, eventId: event.id, patch });
    if (!updated) throw new AppError("CONFLICT", "Event was changed by someone else");
    // Exceptions refer to the old occurrence dates; a changed schedule drops them.
    if (timingChanged) await deleteExceptions(tx, event.id);
    await replaceParticipants(tx, {
      familyId: family.id,
      eventId: event.id,
      userIds: participantIds,
    });
    await replaceEventReminders(tx, { familyId: family.id, eventId: event.id, offsets: reminders });
    await scheduleEventReminders(tx, updated);
    if (patch.visibility !== event.visibility) {
      await signalEvent(tx, { ...updated, visibility: "FAMILY" }, "updated");
    }
    await signalEvent(tx, updated, "updated");
    await logEvent(tx, updated, userId, "event.updated");
    return {
      id: event.id,
      // Birthdays are edited through their first date; open the next one.
      occurrenceDate:
        updated.kind === "BIRTHDAY"
          ? upcomingOccurrence(updated, todayIn(family.timezone))
          : recurring
            ? addDays(occurrenceDate, shift)
            : anchorOf(updated),
    };
  });
}

export async function removeEvent(
  db: Database,
  userId: string,
  eventId: string,
  query: z.infer<typeof deleteEventQuerySchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { event, family } = await lockEventForMember(tx, userId, eventId);
    const recurring = event.rrule !== null;
    const scope: EditScope = recurring ? query.scope : "ALL";
    const anchor = anchorOf(event);
    const occurrenceDate = recurring ? requireOccurrence(event, query.occurrenceDate) : anchor;

    if (scope === "THIS_OCCURRENCE") {
      await upsertException(tx, {
        familyId: family.id,
        eventId: event.id,
        occurrenceDate,
        values: {
          cancelled: true,
          title: null,
          description: null,
          startAt: null,
          endAt: null,
          startDate: null,
          endDate: null,
        },
      });
      const updated = await updateEvent(tx, { familyId: family.id, eventId: event.id, patch: {} });
      if (updated) await scheduleEventReminders(tx, updated);
    } else if (scope === "THIS_AND_FUTURE" && occurrenceDate !== anchor) {
      await endSeriesBefore(tx, event, occurrenceDate);
      const ended = await findEventById(tx, event.id);
      if (ended) await scheduleEventReminders(tx, ended);
    } else {
      await softDeleteEvent(tx, family.id, event.id);
      await scheduleEventReminders(tx, { ...event, deletedAt: new Date() });
      await cancelPendingNotifications(tx, {
        subjectType: "event",
        subjectId: event.id,
        eventType: "EVENT_REMINDER",
      });
    }
    await signalEvent(tx, event, scope === "ALL" ? "deleted" : "updated");
    await logEvent(tx, event, userId, "event.deleted");
  });
}

// ---------------------------------------------------------------- queries

export async function getEvents(
  db: DbExecutor,
  userId: string,
  familyId: string,
  range: z.infer<typeof eventRangeSchema>,
): Promise<{ today: string; occurrences: OccurrenceDto[] }> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const tz = family.timezone;
  const rows = await listEventsForRange(db, {
    familyId,
    userId,
    fromDate: range.from,
    toDate: range.to,
    fromInstant: zonedToUtc(range.from, "00:00", tz),
    toInstant: zonedToUtc(addDays(range.to, 1), "00:00", tz),
  });
  const ids = rows.map((row) => row.id);
  const [participants, exceptions] = await Promise.all([
    listParticipants(db, ids),
    listExceptions(db, ids),
  ]);
  const byDate = exceptionMap(exceptions);

  const occurrences: OccurrenceDto[] = [];
  for (const event of rows) {
    const from = addDays(range.from, -spanDays(baseTiming(event)) - 1);
    for (const date of occurrenceDates(ruleOf(event), anchorOf(event), from, range.to)) {
      const occurrence = resolveOccurrence(event, date, byDate.get(`${event.id}:${date}`));
      if (occurrence.cancelled) continue;
      const dto = toOccurrenceDto(event, occurrence, participants, tz);
      if (overlaps(dto, range.from, range.to)) occurrences.push(dto);
    }
  }
  occurrences.sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) ||
      Number(b.allDay) - Number(a.allDay) ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.title.localeCompare(b.title, "ru"),
  );
  return { today: todayIn(tz), occurrences };
}

export async function getEvent(
  db: DbExecutor,
  userId: string,
  eventId: string,
  date: string | undefined,
): Promise<EventDetailDto> {
  const { event, family } = await loadEventForMember(db, userId, eventId);
  const anchor = anchorOf(event);
  const rule = ruleOf(event);
  const occurrenceDate = date ?? upcomingOccurrence(event, todayIn(family.timezone));
  if (occurrenceDates(rule, anchor, occurrenceDate, occurrenceDate).length !== 1) {
    throw new AppError("NOT_FOUND", "Occurrence not found");
  }
  const [participants, exceptions, reminderRows] = await Promise.all([
    listParticipants(db, [event.id]),
    listExceptions(db, [event.id]),
    listEventReminders(db, [event.id]),
  ]);
  const exception = exceptionMap(exceptions).get(`${event.id}:${occurrenceDate}`);
  if (exception?.cancelled) throw new AppError("NOT_FOUND", "Occurrence not found");
  const occurrence = resolveOccurrence(event, occurrenceDate, exception);
  return {
    ...toOccurrenceDto(event, occurrence, participants, family.timezone),
    familyId: event.familyId,
    description: occurrence.description,
    createdBy: event.createdBy,
    version: event.version,
    recurrence: event.kind === "BIRTHDAY" ? null : rule,
    seriesStartDate: anchor,
    reminders: reminderRows.map((row) => row.offsetMinutes),
    showAge: event.birthYear !== null,
    today: todayIn(family.timezone),
  };
}

// Dashboard: today's occurrences.
export async function getTodayEvents(db: DbExecutor, userId: string, familyId: string) {
  const family = await requireFamilyMembership(db, userId, familyId);
  const today = todayIn(family.timezone);
  return getEvents(db, userId, familyId, { from: today, to: today });
}
