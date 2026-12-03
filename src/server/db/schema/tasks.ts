import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  time,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Relative import: drizzle-kit loads this file without the `@/` path alias.
import type { TaskPriority, TaskStatus, TaskVisibility } from "../../../lib/tasks";

import { createdAt, primaryId, timestamptz, updatedAt } from "./columns";
import { families } from "./families";
import { users } from "./users";

const familyRef = () =>
  uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "restrict" });

const userRef = (name: string) =>
  uuid(name)
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

// A recurring series. Instances are ordinary tasks that reference the series;
// the next instance is created when the current one is closed.
export const taskRecurrences = pgTable(
  "task_recurrences",
  {
    id: primaryId(),
    familyId: familyRef(),
    // RFC 5545 RRULE subset: FREQ, INTERVAL, BYDAY (weekly).
    rrule: text("rrule").notNull(),
    // First occurrence (DTSTART), a calendar day in the family's time zone.
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("task_recurrences_family_id_id_unique").on(t.familyId, t.id),
    check("task_recurrences_rrule_format", sql`${t.rrule} ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)'`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: primaryId(),
    // Private tasks also belong to a family; only their creator can see them.
    familyId: familyRef(),
    visibility: text("visibility").$type<TaskVisibility>().notNull().default("FAMILY"),
    title: text("title").notNull(),
    description: text("description"),
    creatorId: userRef("creator_id"),
    status: text("status").$type<TaskStatus>().notNull().default("NEW"),
    priority: text("priority").$type<TaskPriority>().notNull().default("MEDIUM"),
    // Due date and optional wall-clock time in the family's time zone.
    dueDate: date("due_date", { mode: "string" }),
    dueTime: time("due_time"),
    completedAt: timestamptz("completed_at"),
    recurrenceId: uuid("recurrence_id"),
    // The series occurrence this instance stands for; unique per series, so a
    // retried or concurrent close never creates a second next instance.
    occurrenceDate: date("occurrence_date", { mode: "string" }),
    // Escalating due-date reminders (Phase 7); see dueReminderTimes.
    remind: boolean("remind").notNull().default(true),
    // Optional client key: a retried create returns the same task.
    idempotencyKey: text("idempotency_key"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    unique("tasks_family_id_id_unique").on(t.familyId, t.id),
    unique("tasks_family_idempotency_unique").on(t.familyId, t.idempotencyKey),
    unique("tasks_recurrence_occurrence_unique").on(t.recurrenceId, t.occurrenceDate),
    foreignKey({
      name: "tasks_recurrence_fk",
      columns: [t.familyId, t.recurrenceId],
      foreignColumns: [taskRecurrences.familyId, taskRecurrences.id],
    }).onDelete("restrict"),
    index("tasks_family_status_due_idx").on(t.familyId, t.status, t.dueDate),
    index("tasks_creator_idx").on(t.creatorId),
    check("tasks_visibility_valid", sql`${t.visibility} IN ('FAMILY', 'PRIVATE')`),
    check(
      "tasks_status_valid",
      sql`${t.status} IN ('NEW', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    ),
    check("tasks_priority_valid", sql`${t.priority} IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')`),
    check("tasks_title_valid", sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`),
    check(
      "tasks_description_length",
      sql`${t.description} IS NULL OR length(${t.description}) <= 5000`,
    ),
    check("tasks_due_time_needs_date", sql`${t.dueTime} IS NULL OR ${t.dueDate} IS NOT NULL`),
    check(
      "tasks_completed_at_consistent",
      sql`(${t.status} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`,
    ),
    check(
      "tasks_occurrence_consistent",
      sql`(${t.recurrenceId} IS NULL) = (${t.occurrenceDate} IS NULL)`,
    ),
    check("tasks_version_positive", sql`${t.version} > 0`),
  ],
);

export const taskAssignees = pgTable(
  "task_assignees",
  {
    id: primaryId(),
    familyId: familyRef(),
    taskId: uuid("task_id").notNull(),
    userId: userRef("user_id"),
    assignedBy: userRef("assigned_by"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("task_assignees_task_user_unique").on(t.taskId, t.userId),
    foreignKey({
      name: "task_assignees_task_fk",
      columns: [t.familyId, t.taskId],
      foreignColumns: [tasks.familyId, tasks.id],
    }).onDelete("cascade"),
    index("task_assignees_family_user_idx").on(t.familyId, t.userId),
  ],
);

export const taskChecklistItems = pgTable(
  "task_checklist_items",
  {
    id: primaryId(),
    familyId: familyRef(),
    taskId: uuid("task_id").notNull(),
    title: text("title").notNull(),
    isCompleted: boolean("is_completed").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: "task_checklist_items_task_fk",
      columns: [t.familyId, t.taskId],
      foreignColumns: [tasks.familyId, tasks.id],
    }).onDelete("cascade"),
    index("task_checklist_items_task_idx").on(t.taskId, t.sortOrder),
    check(
      "task_checklist_items_title_valid",
      sql`btrim(${t.title}) <> '' AND length(${t.title}) <= 200`,
    ),
  ],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: primaryId(),
    familyId: familyRef(),
    taskId: uuid("task_id").notNull(),
    userId: userRef("user_id"),
    body: text("body").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamptz("deleted_at"),
  },
  (t) => [
    foreignKey({
      name: "task_comments_task_fk",
      columns: [t.familyId, t.taskId],
      foreignColumns: [tasks.familyId, tasks.id],
    }).onDelete("cascade"),
    index("task_comments_task_created_idx").on(t.taskId, t.createdAt),
    check("task_comments_body_valid", sql`btrim(${t.body}) <> '' AND length(${t.body}) <= 4000`),
  ],
);

export const NOTIFICATION_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SENT",
  "RETRY",
  "FAILED",
  "CANCELLED",
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  "TASK_ASSIGNED",
  "TASK_DUE_SOON",
  "EVENT_REMINDER",
  "REMINDER",
  // Phase 12C: a task still open after its due day, new shopping items, the
  // morning summary.
  "TASK_OVERDUE",
  "SHOPPING_ADDED",
  "DAILY_DIGEST",
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

// Transactional outbox (docs/ARCHITECTURE.md §9): rows are written in the
// business transaction and delivered later by the worker (Phase 8), which
// fans each event out to the recipient's enabled channels.
export const notificationOutbox = pgTable(
  "notification_outbox",
  {
    id: primaryId(),
    familyId: uuid("family_id").references(() => families.id, { onDelete: "restrict" }),
    recipientUserId: userRef("recipient_user_id"),
    eventType: text("event_type").$type<NotificationEventType>().notNull(),
    // The record the event is about; the worker reloads it at delivery time,
    // so the payload carries identifiers only, never private content.
    subjectType: text("subject_type").notNull(),
    subjectId: uuid("subject_id").notNull(),
    payload: jsonb("payload").$type<Record<string, string>>().notNull().default({}),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: text("status").$type<NotificationStatus>().notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamptz("next_attempt_at").notNull().defaultNow(),
    lockedAt: timestamptz("locked_at"),
    sentAt: timestamptz("sent_at"),
    lastErrorCode: text("last_error_code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("notification_outbox_status_next_idx").on(t.status, t.nextAttemptAt),
    index("notification_outbox_subject_idx").on(t.subjectType, t.subjectId, t.status),
    check(
      "notification_outbox_status_valid",
      sql`${t.status} IN ('PENDING', 'PROCESSING', 'SENT', 'RETRY', 'FAILED', 'CANCELLED')`,
    ),
    check(
      "notification_outbox_event_type_valid",
      sql`${t.eventType} IN ('TASK_ASSIGNED', 'TASK_DUE_SOON', 'EVENT_REMINDER', 'REMINDER', 'TASK_OVERDUE', 'SHOPPING_ADDED', 'DAILY_DIGEST')`,
    ),
    check("notification_outbox_attempts_non_negative", sql`${t.attempts} >= 0`),
    // One collecting "new shopping items" message per list and recipient: items
    // added while it waits join it instead of creating another message.
    uniqueIndex("notification_outbox_shopping_pending_unique")
      .on(t.subjectId, t.recipientUserId)
      .where(sql`${t.eventType} = 'SHOPPING_ADDED' AND ${t.status} = 'PENDING'`),
  ],
);

// «Отложить» pressed on a task reminder: the recipient gets no reminder about
// the task before `until` (docs/DEVELOPMENT_PLAN.md, Phase 12C).
export const taskReminderSnoozes = pgTable(
  "task_reminder_snoozes",
  {
    id: primaryId(),
    familyId: familyRef(),
    taskId: uuid("task_id").notNull(),
    userId: userRef("user_id"),
    until: timestamptz("until").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("task_reminder_snoozes_task_user_unique").on(t.taskId, t.userId),
    foreignKey({
      name: "task_reminder_snoozes_task_fk",
      columns: [t.familyId, t.taskId],
      foreignColumns: [tasks.familyId, tasks.id],
    }).onDelete("cascade"),
  ],
);

export type Task = typeof tasks.$inferSelect;
export type TaskRecurrence = typeof taskRecurrences.$inferSelect;
export type TaskAssignee = typeof taskAssignees.$inferSelect;
export type TaskChecklistItem = typeof taskChecklistItems.$inferSelect;
export type TaskComment = typeof taskComments.$inferSelect;
export type NotificationOutboxRow = typeof notificationOutbox.$inferSelect;
export type TaskReminderSnooze = typeof taskReminderSnoozes.$inferSelect;
