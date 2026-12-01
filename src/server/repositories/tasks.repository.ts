import "server-only";

import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import type { TaskStatus } from "@/lib/tasks";
import type { DbExecutor } from "@/server/db/client";
import {
  notificationOutbox,
  taskAssignees,
  taskChecklistItems,
  taskComments,
  taskRecurrences,
  tasks,
  users,
  type NotificationEventType,
  type Task,
  type TaskChecklistItem,
  type TaskComment,
  type TaskRecurrence,
} from "@/server/db/schema";

import { escapeLike } from "./shopping.repository";

// Data access only. Services verify membership and visibility and pass the
// family ID; every query is additionally scoped by family_id.

// A family task, or a private task of `userId`.
export function visibleTo(userId: string): SQL {
  return or(eq(tasks.visibility, "FAMILY"), eq(tasks.creatorId, userId)) as SQL;
}

// ---------------------------------------------------------------- tasks

export type TaskInsert = typeof tasks.$inferInsert;
export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "description"
    | "visibility"
    | "status"
    | "priority"
    | "dueDate"
    | "dueTime"
    | "completedAt"
    | "recurrenceId"
    | "occurrenceDate"
    | "remind"
  >
>;

export async function insertTask(db: DbExecutor, values: TaskInsert): Promise<Task> {
  const [task] = await db.insert(tasks).values(values).returning();
  if (!task) throw new Error("Task insert returned no row");
  return task;
}

// Inserts a recurring instance unless that occurrence already exists.
export async function insertTaskInstance(db: DbExecutor, values: TaskInsert): Promise<Task | null> {
  const [task] = await db
    .insert(tasks)
    .values(values)
    .onConflictDoNothing({ target: [tasks.recurrenceId, tasks.occurrenceDate] })
    .returning();
  return task ?? null;
}

export async function findTaskById(db: DbExecutor, taskId: string): Promise<Task | null> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt)))
    .limit(1);
  return task ?? null;
}

export async function lockTask(
  db: DbExecutor,
  familyId: string,
  taskId: string,
): Promise<Task | null> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.familyId, familyId), isNull(tasks.deletedAt)))
    .for("update")
    .limit(1);
  return task ?? null;
}

export async function findTaskByIdempotencyKey(db: DbExecutor, familyId: string, key: string) {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.familyId, familyId), eq(tasks.idempotencyKey, key)))
    .limit(1);
  return task ?? null;
}

export async function updateTask(
  db: DbExecutor,
  input: { familyId: string; taskId: string; version?: number; patch: TaskPatch },
): Promise<Task | null> {
  const [task] = await db
    .update(tasks)
    .set({ ...input.patch, version: sql`${tasks.version} + 1` })
    .where(
      and(
        eq(tasks.id, input.taskId),
        eq(tasks.familyId, input.familyId),
        isNull(tasks.deletedAt),
        input.version === undefined ? undefined : eq(tasks.version, input.version),
      ),
    )
    .returning();
  return task ?? null;
}

export async function softDeleteTask(db: DbExecutor, familyId: string, taskId: string) {
  const deleted = await db
    .update(tasks)
    .set({ deletedAt: sql`now()`, version: sql`${tasks.version} + 1` })
    .where(and(eq(tasks.id, taskId), eq(tasks.familyId, familyId), isNull(tasks.deletedAt)))
    .returning({ id: tasks.id });
  return deleted.length > 0;
}

export type TaskListFilter = {
  familyId: string;
  userId: string;
  statuses: TaskStatus[];
  privateOnly?: boolean;
  // Tasks assigned to this user, or created by them without assignees.
  mine?: boolean;
  assigneeId?: string;
  priority?: Task["priority"];
  query?: string;
  limit: number;
};

export async function listTasks(db: DbExecutor, filter: TaskListFilter): Promise<Task[]> {
  const assignedTo = (userId: string) =>
    sql`EXISTS (SELECT 1 FROM ${taskAssignees} WHERE ${taskAssignees.taskId} = ${tasks.id} AND ${taskAssignees.userId} = ${userId})`;
  const unassigned = sql`NOT EXISTS (SELECT 1 FROM ${taskAssignees} WHERE ${taskAssignees.taskId} = ${tasks.id})`;

  return db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.familyId, filter.familyId),
        isNull(tasks.deletedAt),
        visibleTo(filter.userId),
        inArray(tasks.status, filter.statuses),
        filter.privateOnly ? eq(tasks.visibility, "PRIVATE") : undefined,
        filter.mine
          ? or(assignedTo(filter.userId), and(eq(tasks.creatorId, filter.userId), unassigned))
          : undefined,
        filter.assigneeId ? assignedTo(filter.assigneeId) : undefined,
        filter.priority ? eq(tasks.priority, filter.priority) : undefined,
        filter.query ? ilike(tasks.title, `%${escapeLike(filter.query)}%`) : undefined,
      ),
    )
    .orderBy(
      sql`${tasks.dueDate} ASC NULLS LAST`,
      sql`${tasks.dueTime} ASC NULLS FIRST`,
      desc(tasks.completedAt),
      asc(tasks.createdAt),
    )
    .limit(filter.limit);
}

// Open tasks visible to the user (dashboard counts are computed from these).
export async function listOpenDueTasks(db: DbExecutor, familyId: string, userId: string) {
  return db
    .select({
      status: tasks.status,
      dueDate: tasks.dueDate,
      dueTime: tasks.dueTime,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.familyId, familyId),
        isNull(tasks.deletedAt),
        visibleTo(userId),
        inArray(tasks.status, ["NEW", "IN_PROGRESS"]),
        sql`${tasks.dueDate} IS NOT NULL`,
      ),
    );
}

// ---------------------------------------------------------------- assignees

export type AssigneeRow = {
  taskId: string;
  userId: string;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
};

export async function listAssignees(db: DbExecutor, taskIds: string[]): Promise<AssigneeRow[]> {
  if (taskIds.length === 0) return [];
  return db
    .select({
      taskId: taskAssignees.taskId,
      userId: taskAssignees.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      photoUrl: users.photoUrl,
    })
    .from(taskAssignees)
    .innerJoin(users, eq(users.id, taskAssignees.userId))
    .where(inArray(taskAssignees.taskId, taskIds))
    .orderBy(asc(taskAssignees.createdAt));
}

export async function listAssigneeIds(db: DbExecutor, taskId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: taskAssignees.userId })
    .from(taskAssignees)
    .where(eq(taskAssignees.taskId, taskId));
  return rows.map((row) => row.userId);
}

// Returns the rows actually inserted (already assigned users are skipped).
export async function addAssignees(
  db: DbExecutor,
  input: { familyId: string; taskId: string; userIds: string[]; assignedBy: string },
) {
  if (input.userIds.length === 0) return [];
  return db
    .insert(taskAssignees)
    .values(
      input.userIds.map((userId) => ({
        familyId: input.familyId,
        taskId: input.taskId,
        userId,
        assignedBy: input.assignedBy,
      })),
    )
    .onConflictDoNothing({ target: [taskAssignees.taskId, taskAssignees.userId] })
    .returning({ id: taskAssignees.id, userId: taskAssignees.userId });
}

export async function removeAssignees(db: DbExecutor, taskId: string, userIds: string[]) {
  if (userIds.length === 0) return;
  await db
    .delete(taskAssignees)
    .where(and(eq(taskAssignees.taskId, taskId), inArray(taskAssignees.userId, userIds)));
}

// ---------------------------------------------------------------- checklist

export async function listChecklistItems(
  db: DbExecutor,
  taskId: string,
): Promise<TaskChecklistItem[]> {
  return db
    .select()
    .from(taskChecklistItems)
    .where(eq(taskChecklistItems.taskId, taskId))
    .orderBy(asc(taskChecklistItems.sortOrder), asc(taskChecklistItems.createdAt));
}

export async function checklistStats(db: DbExecutor, taskIds: string[]) {
  if (taskIds.length === 0) return [];
  return db
    .select({
      taskId: taskChecklistItems.taskId,
      total: count(),
      done: sql<number>`count(*) FILTER (WHERE ${taskChecklistItems.isCompleted})`.mapWith(Number),
    })
    .from(taskChecklistItems)
    .where(inArray(taskChecklistItems.taskId, taskIds))
    .groupBy(taskChecklistItems.taskId);
}

export async function insertChecklistItems(
  db: DbExecutor,
  items: { familyId: string; taskId: string; title: string; isCompleted?: boolean }[],
): Promise<TaskChecklistItem[]> {
  if (items.length === 0) return [];
  const [first] = items;
  const [{ next } = { next: 0 }] = await db
    .select({ next: sql<number>`coalesce(max(${taskChecklistItems.sortOrder}), -1) + 1` })
    .from(taskChecklistItems)
    .where(eq(taskChecklistItems.taskId, first?.taskId ?? ""));
  return db
    .insert(taskChecklistItems)
    .values(items.map((item, index) => ({ ...item, sortOrder: Number(next) + index })))
    .returning();
}

export async function countChecklistItems(db: DbExecutor, taskId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(taskChecklistItems)
    .where(eq(taskChecklistItems.taskId, taskId));
  return row?.total ?? 0;
}

export async function findChecklistItem(db: DbExecutor, itemId: string) {
  const [item] = await db
    .select()
    .from(taskChecklistItems)
    .where(eq(taskChecklistItems.id, itemId))
    .limit(1);
  return item ?? null;
}

export async function updateChecklistItem(
  db: DbExecutor,
  input: {
    familyId: string;
    itemId: string;
    patch: Partial<Pick<TaskChecklistItem, "title" | "isCompleted">>;
  },
) {
  const [item] = await db
    .update(taskChecklistItems)
    .set(input.patch)
    .where(
      and(eq(taskChecklistItems.id, input.itemId), eq(taskChecklistItems.familyId, input.familyId)),
    )
    .returning();
  return item ?? null;
}

export async function deleteChecklistItem(db: DbExecutor, familyId: string, itemId: string) {
  await db
    .delete(taskChecklistItems)
    .where(and(eq(taskChecklistItems.id, itemId), eq(taskChecklistItems.familyId, familyId)));
}

// ---------------------------------------------------------------- comments

export type CommentRow = TaskComment & {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
};

export async function listComments(db: DbExecutor, taskId: string): Promise<CommentRow[]> {
  return db
    .select({
      id: taskComments.id,
      familyId: taskComments.familyId,
      taskId: taskComments.taskId,
      userId: taskComments.userId,
      body: taskComments.body,
      createdAt: taskComments.createdAt,
      updatedAt: taskComments.updatedAt,
      deletedAt: taskComments.deletedAt,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      photoUrl: users.photoUrl,
    })
    .from(taskComments)
    .innerJoin(users, eq(users.id, taskComments.userId))
    .where(and(eq(taskComments.taskId, taskId), isNull(taskComments.deletedAt)))
    .orderBy(asc(taskComments.createdAt), asc(taskComments.id));
}

export async function commentCounts(db: DbExecutor, taskIds: string[]) {
  if (taskIds.length === 0) return [];
  return db
    .select({ taskId: taskComments.taskId, total: count() })
    .from(taskComments)
    .where(and(inArray(taskComments.taskId, taskIds), isNull(taskComments.deletedAt)))
    .groupBy(taskComments.taskId);
}

export async function insertComment(
  db: DbExecutor,
  values: { familyId: string; taskId: string; userId: string; body: string },
): Promise<TaskComment> {
  const [comment] = await db.insert(taskComments).values(values).returning();
  if (!comment) throw new Error("Comment insert returned no row");
  return comment;
}

export async function findComment(db: DbExecutor, commentId: string) {
  const [comment] = await db
    .select()
    .from(taskComments)
    .where(and(eq(taskComments.id, commentId), isNull(taskComments.deletedAt)))
    .limit(1);
  return comment ?? null;
}

export async function updateComment(
  db: DbExecutor,
  input: { familyId: string; commentId: string; patch: { body?: string; deletedAt?: Date } },
) {
  const [comment] = await db
    .update(taskComments)
    .set(input.patch)
    .where(
      and(
        eq(taskComments.id, input.commentId),
        eq(taskComments.familyId, input.familyId),
        isNull(taskComments.deletedAt),
      ),
    )
    .returning();
  return comment ?? null;
}

// ---------------------------------------------------------------- recurrence

export async function insertRecurrence(
  db: DbExecutor,
  values: { familyId: string; rrule: string; startsOn: string; createdBy: string },
): Promise<TaskRecurrence> {
  const [recurrence] = await db.insert(taskRecurrences).values(values).returning();
  if (!recurrence) throw new Error("Recurrence insert returned no row");
  return recurrence;
}

export async function findRecurrence(db: DbExecutor, familyId: string, recurrenceId: string) {
  const [recurrence] = await db
    .select()
    .from(taskRecurrences)
    .where(and(eq(taskRecurrences.id, recurrenceId), eq(taskRecurrences.familyId, familyId)))
    .limit(1);
  return recurrence ?? null;
}

export async function updateRecurrence(
  db: DbExecutor,
  input: {
    familyId: string;
    recurrenceId: string;
    patch: Partial<Pick<TaskRecurrence, "rrule" | "startsOn" | "active">>;
  },
) {
  await db
    .update(taskRecurrences)
    .set(input.patch)
    .where(
      and(eq(taskRecurrences.id, input.recurrenceId), eq(taskRecurrences.familyId, input.familyId)),
    );
}

// ---------------------------------------------------------------- outbox

export type OutboxInsert = {
  familyId: string;
  recipientUserId: string;
  eventType: NotificationEventType;
  subjectType: "task" | "event" | "reminder";
  subjectId: string;
  payload: Record<string, string>;
  idempotencyKey: string;
  nextAttemptAt: Date;
};

// A repeated key leaves the event untouched, except that a cancelled event is
// scheduled again (e.g. a due date changed back to an earlier value).
export async function enqueueNotifications(db: DbExecutor, events: OutboxInsert[]) {
  if (events.length === 0) return;
  await db
    .insert(notificationOutbox)
    .values(events)
    .onConflictDoUpdate({
      target: notificationOutbox.idempotencyKey,
      set: { status: "PENDING", nextAttemptAt: sql`excluded.next_attempt_at` },
      setWhere: eq(notificationOutbox.status, "CANCELLED"),
    });
}

// Cancels events about a subject that have not been delivered yet.
export async function cancelPendingNotifications(
  db: DbExecutor,
  input: {
    subjectType?: "task" | "event" | "reminder";
    subjectId: string;
    eventType: NotificationEventType;
    recipientUserIds?: string[];
    exceptKeys?: string[];
  },
) {
  await db
    .update(notificationOutbox)
    .set({ status: "CANCELLED" })
    .where(
      and(
        eq(notificationOutbox.subjectType, input.subjectType ?? "task"),
        eq(notificationOutbox.subjectId, input.subjectId),
        eq(notificationOutbox.eventType, input.eventType),
        inArray(notificationOutbox.status, ["PENDING", "RETRY"]),
        input.recipientUserIds
          ? inArray(notificationOutbox.recipientUserId, input.recipientUserIds)
          : undefined,
        input.exceptKeys && input.exceptKeys.length > 0
          ? sql`${notificationOutbox.idempotencyKey} NOT IN ${input.exceptKeys}`
          : undefined,
      ),
    );
}

// Serializes closing instances of one series.
export async function lockRecurrence(db: DbExecutor, familyId: string, recurrenceId: string) {
  const [recurrence] = await db
    .select()
    .from(taskRecurrences)
    .where(and(eq(taskRecurrences.id, recurrenceId), eq(taskRecurrences.familyId, familyId)))
    .for("update")
    .limit(1);
  return recurrence ?? null;
}

// True when the series already has an instance after this occurrence
// (including deleted ones): each instance creates at most one successor.
export async function hasLaterInstance(
  db: DbExecutor,
  recurrenceId: string,
  occurrenceDate: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(eq(tasks.recurrenceId, recurrenceId), sql`${tasks.occurrenceDate} > ${occurrenceDate}`),
    )
    .limit(1);
  return Boolean(row);
}
