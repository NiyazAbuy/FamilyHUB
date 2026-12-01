import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Relative import: drizzle-kit loads this file without the `@/` path alias.
import type { EventKind } from "../../../lib/calendar";
import type { TaskVisibility } from "../../../lib/tasks";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { notificationOutbox, type NotificationEventType } from "./tasks";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const userRef = (name: string) =>
  uuid(name)
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

// A single event or a recurring series. Occurrences are expanded on read for
// the requested range and never stored (FR-CAL-06); per-occurrence changes are
// stored as exceptions.
export const events = pgTable(
  "events",
  {
    id: primaryId(),
    familyId: familyRef(),
    // Private events belong to a family but only their creator sees them.
    visibility: text("visibility").$type<TaskVisibility>().notNull().default("FAMILY"),
    kind: text("kind").$type<EventKind>().notNull().default("EVENT"),
    title: text("title").notNull(),
    description: text("description"),
    allDay: boolean("all_day").notNull().default(false),
    // Timed events: UTC instants. All-day events: calendar dates (end inclusive).
    startAt: timestamptz("start_at"),
    endAt: timestamptz("end_at"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    // Time zone the wall-clock time of a recurring timed event follows.
    timezone: text("timezone").notNull(),
    // RFC 5545 RRULE subset (FREQ, INTERVAL, BYDAY, UNTIL); NULL = single event.
    rrule: text("rrule"),
    // Birthdays: the year of birth when known (to show the age).
    birthYear: integer("birth_year"),
    createdBy: userRef("created_by"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("events_family_id_id_unique").on(t.familyId, t.id),
    index("events_family_start_at_idx").on(t.familyId, t.startAt),
    index("events_family_start_date_idx").on(t.familyId, t.startDate),
    check("events_visibility_valid", sql`${t.visibility} IN ('FAMILY', 'PRIVATE')`),
    check("events_kind_valid", sql`${t.kind} IN ('EVENT', 'BIRTHDAY')`),
    check("events_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`),
    check(
      "events_description_length",
      sql`${t.description} IS NULL OR length(${t.description}) <= 5000`,
    ),
    check(
      "events_timing_valid",
      sql`(${t.allDay} AND ${t.startDate} IS NOT NULL AND ${t.endDate} IS NOT NULL
            AND ${t.startAt} IS NULL AND ${t.endAt} IS NULL AND ${t.endDate} >= ${t.startDate})
        OR (NOT ${t.allDay} AND ${t.startAt} IS NOT NULL AND ${t.endAt} IS NOT NULL
            AND ${t.startDate} IS NULL AND ${t.endDate} IS NULL AND ${t.endAt} >= ${t.startAt})`,
    ),
    check(
      "events_rrule_format",
      sql`${t.rrule} IS NULL OR ${t.rrule} ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)'`,
    ),
    check("events_birthday_all_day", sql`${t.kind} <> 'BIRTHDAY' OR ${t.allDay}`),
    check(
      "events_birth_year_range",
      sql`${t.birthYear} IS NULL OR (${t.birthYear} BETWEEN 1900 AND 2200)`,
    ),
    check("events_version_positive", sql`${t.version} > 0`),
  ],
);

export const eventParticipants = pgTable(
  "event_participants",
  {
    id: primaryId(),
    familyId: familyRef(),
    eventId: uuid("event_id").notNull(),
    userId: userRef("user_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("event_participants_event_user_unique").on(t.eventId, t.userId),
    foreignKey({
      name: "event_participants_event_fk",
      columns: [t.familyId, t.eventId],
      foreignColumns: [events.familyId, events.id],
    }).onDelete("cascade"),
    index("event_participants_family_user_idx").on(t.familyId, t.userId),
  ],
);

// A changed or cancelled occurrence of a series ("only this occurrence").
export const eventExceptions = pgTable(
  "event_exceptions",
  {
    id: primaryId(),
    familyId: familyRef(),
    eventId: uuid("event_id").notNull(),
    // The original date of the occurrence (in the event's time zone).
    occurrenceDate: date("occurrence_date", { mode: "string" }).notNull(),
    cancelled: boolean("cancelled").notNull().default(false),
    title: text("title"),
    description: text("description"),
    startAt: timestamptz("start_at"),
    endAt: timestamptz("end_at"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("event_exceptions_event_occurrence_unique").on(t.eventId, t.occurrenceDate),
    foreignKey({
      name: "event_exceptions_event_fk",
      columns: [t.familyId, t.eventId],
      foreignColumns: [events.familyId, events.id],
    }).onDelete("cascade"),
    check(
      "event_exceptions_title_valid",
      sql`${t.title} IS NULL OR (btrim(${t.title}) <> '' AND length(${t.title}) <= 200)`,
    ),
    check(
      "event_exceptions_description_length",
      sql`${t.description} IS NULL OR length(${t.description}) <= 5000`,
    ),
    check(
      "event_exceptions_time_pair",
      sql`(${t.startAt} IS NULL) = (${t.endAt} IS NULL) AND (${t.startDate} IS NULL) = (${t.endDate} IS NULL)`,
    ),
  ],
);

// One reminder offset of an event. The worker fires it before each occurrence
// and moves `next_fire_at` to the following occurrence.
export const eventReminders = pgTable(
  "event_reminders",
  {
    id: primaryId(),
    familyId: familyRef(),
    eventId: uuid("event_id").notNull(),
    offsetMinutes: integer("offset_minutes").notNull(),
    // Occurrence the next reminder is for, and when it fires; NULL = nothing left.
    nextOccurrenceDate: date("next_occurrence_date", { mode: "string" }),
    nextFireAt: timestamptz("next_fire_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("event_reminders_event_offset_unique").on(t.eventId, t.offsetMinutes),
    foreignKey({
      name: "event_reminders_event_fk",
      columns: [t.familyId, t.eventId],
      foreignColumns: [events.familyId, events.id],
    }).onDelete("cascade"),
    index("event_reminders_next_fire_idx").on(t.nextFireAt),
    check("event_reminders_offset_range", sql`${t.offsetMinutes} BETWEEN 0 AND 10080`),
    check(
      "event_reminders_next_pair",
      sql`(${t.nextOccurrenceDate} IS NULL) = (${t.nextFireAt} IS NULL)`,
    ),
  ],
);

export const REMINDER_STATUSES = ["ACTIVE", "SENT", "CANCELLED"] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

// A standalone personal reminder ("напомнить мне … в …").
export const reminders = pgTable(
  "reminders",
  {
    id: primaryId(),
    familyId: familyRef(),
    // Creator and recipient.
    userId: userRef("user_id"),
    title: text("title").notNull(),
    remindAt: timestamptz("remind_at").notNull(),
    status: text("status").$type<ReminderStatus>().notNull().default("ACTIVE"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("reminders_family_user_remind_idx").on(t.familyId, t.userId, t.remindAt),
    check("reminders_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`),
    check("reminders_status_valid", sql`${t.status} IN ('ACTIVE', 'SENT', 'CANCELLED')`),
    check("reminders_version_positive", sql`${t.version} > 0`),
  ],
);

// In-app inbox. One row per delivered outbox event (unique `outbox_id`), so a
// reprocessed event never shows twice.
export const notifications = pgTable(
  "notifications",
  {
    id: primaryId(),
    userId: userRef("user_id"),
    familyId: uuid("family_id").references(() => families.id, { onDelete: "restrict" }),
    outboxId: uuid("outbox_id")
      .notNull()
      .unique()
      .references(() => notificationOutbox.id, { onDelete: "restrict" }),
    type: text("type").$type<NotificationEventType>().notNull(),
    // Snapshot of the subject's title at delivery time.
    title: text("title").notNull(),
    // When the subject happens or is due (event start, task deadline).
    occursAt: timestamptz("occurs_at"),
    // In-app path to open, e.g. /tasks/<id>.
    link: text("link"),
    readAt: timestamptz("read_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("notifications_user_unread_idx")
      .on(t.userId)
      .where(sql`${t.readAt} IS NULL`),
    check("notifications_link_relative", sql`${t.link} IS NULL OR ${t.link} LIKE '/%'`),
  ],
);

export type Event = typeof events.$inferSelect;
export type EventParticipant = typeof eventParticipants.$inferSelect;
export type EventException = typeof eventExceptions.$inferSelect;
export type EventReminder = typeof eventReminders.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
