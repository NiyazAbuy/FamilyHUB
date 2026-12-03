import "server-only";

import { z } from "zod";

import { AppError } from "@/lib/errors/app-error";
import {
  CHECKLIST_ITEMS_MAX,
  CHECKLIST_TITLE_MAX,
  dueState,
  isClosedStatus,
  nextInstanceDate,
  nowTimeIn,
  OVERDUE_REMINDER_TIMES,
  parseRule,
  RECURRENCE_FREQUENCIES,
  RECURRENCE_INTERVAL_MAX,
  dueReminderTimes,
  serializeRule,
  TASK_COMMENT_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  TASK_VISIBILITIES,
  todayIn,
  WEEKDAYS,
  type DueState,
  type RecurrenceRule,
  type TaskPriority,
  type TaskStatus,
  type TaskVisibility,
  zonedToUtc,
} from "@/lib/tasks";
import { addDays } from "@/lib/inventory";
import { uuidSchema } from "@/lib/validation/http";
import type { Database, DbExecutor } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import type { Family, Task } from "@/server/db/schema";
import { notifyFamily } from "@/server/realtime/notify";
import { logActivity } from "@/server/repositories/activity.repository";
import { listActiveMembers } from "@/server/repositories/families.repository";
import {
  addAssignees,
  cancelPendingNotifications,
  checklistStats,
  commentCounts,
  countChecklistItems,
  deleteChecklistItem,
  enqueueNotifications,
  findChecklistItem,
  findComment,
  findRecurrence,
  findTaskById,
  findTaskByIdempotencyKey,
  hasLaterInstance,
  insertChecklistItems,
  insertComment,
  insertRecurrence,
  insertTask,
  insertTaskInstance,
  listAssigneeIds,
  listAssignees,
  listChecklistItems,
  listComments,
  listOpenDueTasks,
  listTasks,
  lockRecurrence,
  lockTask,
  removeAssignees,
  softDeleteTask,
  updateChecklistItem,
  updateComment,
  updateRecurrence,
  updateTask,
  type AssigneeRow,
  type TaskPatch,
} from "@/server/repositories/tasks.repository";

import { upsertSnooze } from "@/server/repositories/notification-jobs.repository";

import { requireFamilyMembership } from "./families.service";

// ---------------------------------------------------------------- schemas

const isoDateSchema = z.iso.date();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const versionSchema = z.number().int().positive();
const titleSchema = z.string().trim().min(1).max(TASK_TITLE_MAX);
const descriptionSchema = z.string().trim().max(TASK_DESCRIPTION_MAX);
const userIdsSchema = z.array(uuidSchema).max(20);

export const recurrenceRuleSchema = z
  .object({
    freq: z.enum(RECURRENCE_FREQUENCIES),
    interval: z.number().int().min(1).max(RECURRENCE_INTERVAL_MAX).default(1),
    byDay: z.array(z.enum(WEEKDAYS)).min(1).max(7).optional(),
  })
  .strict();

export const createTaskSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.nullish(),
    visibility: z.enum(TASK_VISIBILITIES).default("FAMILY"),
    priority: z.enum(TASK_PRIORITIES).default("MEDIUM"),
    dueDate: isoDateSchema.nullish(),
    dueTime: timeSchema.nullish(),
    assigneeIds: userIdsSchema.default([]),
    recurrence: recurrenceRuleSchema.nullish(),
    remind: z.boolean().default(true),
  })
  .strict()
  .refine((value) => !value.dueTime || value.dueDate, {
    message: "dueTime requires dueDate",
    path: ["dueTime"],
  })
  .refine((value) => !value.recurrence || value.dueDate, {
    message: "recurrence requires dueDate",
    path: ["recurrence"],
  });

export const updateTaskSchema = z
  .object({
    version: versionSchema,
    title: titleSchema.optional(),
    description: descriptionSchema.nullable().optional(),
    visibility: z.enum(TASK_VISIBILITIES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    dueDate: isoDateSchema.nullable().optional(),
    dueTime: timeSchema.nullable().optional(),
    remind: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1, "At least one field is required");

export const assigneesSchema = z.object({ userIds: userIdsSchema }).strict();
export const recurrenceSchema = z.object({ recurrence: recurrenceRuleSchema.nullable() }).strict();
export const createChecklistItemSchema = z
  .object({ title: z.string().trim().min(1).max(CHECKLIST_TITLE_MAX) })
  .strict();
export const updateChecklistItemSchema = z
  .object({
    title: z.string().trim().min(1).max(CHECKLIST_TITLE_MAX).optional(),
    isCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");
export const commentSchema = z
  .object({ body: z.string().trim().min(1).max(TASK_COMMENT_MAX) })
  .strict();

export const TASK_VIEWS = ["all", "mine", "private"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const TASK_STATUS_FILTERS = ["open", "completed", "cancelled", "all"] as const;
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

export const taskQuerySchema = z.object({
  view: z.enum(TASK_VIEWS).default("all"),
  status: z.enum(TASK_STATUS_FILTERS).default("open"),
  assigneeId: uuidSchema.optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  query: z.string().trim().max(100).optional(),
});

// ---------------------------------------------------------------- DTOs

export type PersonDto = { userId: string; name: string; photoUrl: string | null };

export type TaskSummaryDto = {
  id: string;
  familyId: string;
  title: string;
  visibility: TaskVisibility;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  dueTime: string | null;
  due: DueState;
  completedAt: string | null;
  assignees: PersonDto[];
  checklist: { done: number; total: number };
  commentCount: number;
  recurring: boolean;
  remind: boolean;
  creatorId: string;
  version: number;
};

export type ChecklistItemDto = { id: string; title: string; isCompleted: boolean };

export type CommentDto = {
  id: string;
  body: string;
  author: PersonDto;
  createdAt: string;
  edited: boolean;
  mine: boolean;
};

export type TaskDetailDto = TaskSummaryDto & {
  description: string | null;
  creator: PersonDto | null;
  createdAt: string;
  checklistItems: ChecklistItemDto[];
  comments: CommentDto[];
  recurrence: RecurrenceRule | null;
  today: string;
};

export type TaskListDto = { today: string; tasks: TaskSummaryDto[] };

function unprocessable(reason: string, extra: Record<string, unknown> = {}): AppError {
  return new AppError("UNPROCESSABLE", reason, { details: [{ reason, ...extra }] });
}

function personName(row: {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}): string {
  return [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "";
}

function toPerson(row: AssigneeRow | (Omit<AssigneeRow, "taskId"> & { taskId?: string })) {
  return { userId: row.userId, name: personName(row), photoUrl: row.photoUrl };
}

// PostgreSQL `time` comes back as HH:MM:SS.
function shortTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null;
}

type Clock = { today: string; nowTime: string };

function clockFor(family: Family, now: Date = new Date()): Clock {
  return { today: todayIn(family.timezone, now), nowTime: nowTimeIn(family.timezone, now) };
}

async function toSummaries(
  db: DbExecutor,
  rows: Task[],
  clock: Clock,
  activeRecurrences: Set<string>,
): Promise<TaskSummaryDto[]> {
  const ids = rows.map((task) => task.id);
  const [assignees, stats, comments] = await Promise.all([
    listAssignees(db, ids),
    checklistStats(db, ids),
    commentCounts(db, ids),
  ]);
  return rows.map((task) => {
    const stat = stats.find((row) => row.taskId === task.id);
    const dueTime = shortTime(task.dueTime);
    return {
      id: task.id,
      familyId: task.familyId,
      title: task.title,
      visibility: task.visibility,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      dueTime,
      due: dueState(
        { status: task.status, dueDate: task.dueDate, dueTime },
        clock.today,
        clock.nowTime,
      ),
      completedAt: task.completedAt?.toISOString() ?? null,
      assignees: assignees.filter((row) => row.taskId === task.id).map(toPerson),
      checklist: { done: stat?.done ?? 0, total: stat?.total ?? 0 },
      commentCount: comments.find((row) => row.taskId === task.id)?.total ?? 0,
      recurring: task.recurrenceId !== null && activeRecurrences.has(task.recurrenceId),
      remind: task.remind,
      creatorId: task.creatorId,
      version: task.version,
    };
  });
}

async function activeRecurrenceIds(db: DbExecutor, familyId: string, rows: Task[]) {
  const ids = [...new Set(rows.map((task) => task.recurrenceId).filter((id) => id !== null))];
  const found = await Promise.all(ids.map((id) => findRecurrence(db, familyId, id)));
  return new Set(found.filter((row) => row?.active).map((row) => row?.id ?? ""));
}

// ---------------------------------------------------------------- guards

// Private tasks of other members are reported as missing, like records of
// other families.
async function loadTaskForMember(db: DbExecutor, userId: string, taskId: string) {
  const task = await findTaskById(db, taskId);
  if (!task) throw new AppError("NOT_FOUND", "Task not found");
  const family = await requireFamilyMembership(db, userId, task.familyId);
  if (task.visibility === "PRIVATE" && task.creatorId !== userId) {
    throw new AppError("NOT_FOUND", "Task not found");
  }
  return { task, family };
}

async function lockTaskForMember(db: DbExecutor, userId: string, taskId: string) {
  const { family } = await loadTaskForMember(db, userId, taskId);
  const task = await lockTask(db, family.id, taskId);
  if (!task) throw new AppError("NOT_FOUND", "Task not found");
  return { task, family };
}

async function requireAssignableUsers(
  db: DbExecutor,
  task: { familyId: string; visibility: TaskVisibility; creatorId: string },
  userIds: string[],
) {
  // A private task can be assigned only to its creator (decision А).
  if (task.visibility === "PRIVATE" && userIds.some((id) => id !== task.creatorId)) {
    throw unprocessable("ASSIGNEES_NOT_ALLOWED");
  }
  const members = new Set((await listActiveMembers(db, task.familyId)).map((m) => m.userId));
  if (userIds.some((id) => !members.has(id))) throw unprocessable("ASSIGNEE_NOT_MEMBER");
}

// ---------------------------------------------------------------- side effects

async function signalTask(db: DbExecutor, task: Task, op: "created" | "updated" | "deleted") {
  await notifyFamily(db, {
    familyId: task.familyId,
    entity: "task",
    id: task.id,
    op,
    // Private tasks are signalled to their creator only (decision Е).
    ...(task.visibility === "PRIVATE" ? { userId: task.creatorId } : {}),
  });
}

// Family history; private tasks are never recorded.
async function logTask(
  db: DbExecutor,
  task: Task,
  userId: string,
  action: "task.created" | "task.assigned" | "task.completed" | "task.deleted",
  extra: Record<string, string> = {},
) {
  if (task.visibility === "PRIVATE") return;
  await logActivity(db, {
    familyId: task.familyId,
    userId,
    action,
    entityId: task.id,
    metadata: { title: task.title, ...extra },
  });
}

async function notifyAssigned(
  db: DbExecutor,
  task: Task,
  rows: { id: string; userId: string }[],
  assignedBy: string,
) {
  await enqueueNotifications(
    db,
    rows
      .filter((row) => row.userId !== assignedBy)
      .map((row) => ({
        familyId: task.familyId,
        recipientUserId: row.userId,
        eventType: "TASK_ASSIGNED" as const,
        subjectType: "task" as const,
        subjectId: task.id,
        payload: { taskId: task.id },
        idempotencyKey: `task_assigned:${row.id}`,
        nextAttemptAt: new Date(),
      })),
  );
}

// Keeps exactly one pending "due soon" reminder per recipient that matches the
// task's current due date, assignees and status.
async function syncDueReminders(db: DbExecutor, task: Task, family: Family) {
  // Reminders get more frequent as the deadline approaches (dueReminderTimes).
  const times =
    task.remind && task.dueDate && !isClosedStatus(task.status)
      ? dueReminderTimes(task.dueDate, shortTime(task.dueTime), family.timezone)
      : [];
  if (times.length === 0) {
    await cancelPendingNotifications(db, { subjectId: task.id, eventType: "TASK_DUE_SOON" });
    return;
  }
  const assignees = await listAssigneeIds(db, task.id);
  const recipients = assignees.length > 0 ? assignees : [task.creatorId];
  const events = recipients.flatMap((userId) =>
    times.map((remindAt) => ({
      familyId: task.familyId,
      recipientUserId: userId,
      eventType: "TASK_DUE_SOON" as const,
      subjectType: "task" as const,
      subjectId: task.id,
      payload: { taskId: task.id },
      idempotencyKey: `task_due:${task.id}:${userId}:${remindAt.toISOString()}`,
      nextAttemptAt: remindAt,
    })),
  );
  await cancelPendingNotifications(db, {
    subjectId: task.id,
    eventType: "TASK_DUE_SOON",
    exceptKeys: events.map((event) => event.idempotencyKey),
  });
  await enqueueNotifications(db, events);
}

// Creates the next instance of a recurring series when an instance is closed.
// Each instance gets at most one successor; the series row lock and the
// unique (recurrence_id, occurrence_date) constraint rule out duplicates.
async function createNextInstance(db: DbExecutor, task: Task, family: Family, userId: string) {
  if (!task.recurrenceId || !task.occurrenceDate) return;
  const recurrence = await lockRecurrence(db, family.id, task.recurrenceId);
  if (!recurrence?.active) return;
  if (await hasLaterInstance(db, recurrence.id, task.occurrenceDate)) return;

  const date = nextInstanceDate(
    parseRule(recurrence.rrule),
    recurrence.startsOn,
    { occurrenceDate: task.occurrenceDate, dueDate: task.dueDate },
    todayIn(family.timezone),
  );
  const next = await insertTaskInstance(db, {
    familyId: family.id,
    visibility: task.visibility,
    title: task.title,
    description: task.description,
    creatorId: task.creatorId,
    priority: task.priority,
    dueDate: date,
    dueTime: task.dueTime,
    remind: task.remind,
    recurrenceId: recurrence.id,
    occurrenceDate: date,
  });
  if (!next) return;

  const assigneeIds = await listAssigneeIds(db, task.id);
  const members = new Set((await listActiveMembers(db, family.id)).map((m) => m.userId));
  await addAssignees(db, {
    familyId: family.id,
    taskId: next.id,
    userIds: assigneeIds.filter((id) => members.has(id)),
    assignedBy: userId,
  });
  const checklist = await listChecklistItems(db, task.id);
  await insertChecklistItems(
    db,
    checklist.map((item) => ({ familyId: family.id, taskId: next.id, title: item.title })),
  );
  await syncDueReminders(db, next, family);
  await signalTask(db, next, "created");
}

// ---------------------------------------------------------------- tasks

export async function createTask(
  db: Database,
  userId: string,
  familyId: string,
  input: z.infer<typeof createTaskSchema>,
  idempotencyKey: string | null,
): Promise<{ id: string; created: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      const family = await requireFamilyMembership(tx, userId, familyId);
      if (idempotencyKey) {
        const existing = await findTaskByIdempotencyKey(tx, familyId, idempotencyKey);
        if (existing) return { id: existing.id, created: false };
      }
      const assigneeIds = [...new Set(input.assigneeIds)];
      await requireAssignableUsers(
        tx,
        { familyId, visibility: input.visibility, creatorId: userId },
        assigneeIds,
      );

      const recurrence =
        input.recurrence && input.dueDate
          ? await insertRecurrence(tx, {
              familyId,
              rrule: serializeRule(input.recurrence),
              startsOn: input.dueDate,
              createdBy: userId,
            })
          : null;
      const task = await insertTask(tx, {
        familyId,
        visibility: input.visibility,
        title: input.title,
        description: input.description || null,
        creatorId: userId,
        priority: input.priority,
        dueDate: input.dueDate ?? null,
        dueTime: input.dueDate ? (input.dueTime ?? null) : null,
        remind: input.remind,
        recurrenceId: recurrence?.id ?? null,
        occurrenceDate: recurrence ? (input.dueDate ?? null) : null,
        idempotencyKey,
      });
      const added = await addAssignees(tx, {
        familyId,
        taskId: task.id,
        userIds: assigneeIds,
        assignedBy: userId,
      });
      await notifyAssigned(tx, task, added, userId);
      await syncDueReminders(tx, task, family);
      await signalTask(tx, task, "created");
      await logTask(tx, task, userId, "task.created");
      return { id: task.id, created: true };
    });
  } catch (error) {
    // A concurrent retry with the same key won the race: return its result.
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await findTaskByIdempotencyKey(db, familyId, idempotencyKey);
      if (existing) {
        await loadTaskForMember(db, userId, existing.id);
        return { id: existing.id, created: false };
      }
    }
    throw error;
  }
}

export async function changeTask(
  db: Database,
  userId: string,
  taskId: string,
  input: z.infer<typeof updateTaskSchema>,
): Promise<TaskSummaryDto> {
  return db.transaction(async (tx) => {
    const { task, family } = await lockTaskForMember(tx, userId, taskId);
    const { version, ...fields } = input;

    if (fields.visibility === "PRIVATE" && task.visibility !== "PRIVATE") {
      if (task.creatorId !== userId) throw unprocessable("ONLY_CREATOR_CAN_MAKE_PRIVATE");
      const assignees = await listAssigneeIds(tx, task.id);
      if (assignees.some((id) => id !== task.creatorId)) {
        throw unprocessable("ASSIGNEES_NOT_ALLOWED");
      }
    }

    const patch: TaskPatch = {};
    if (fields.title !== undefined) patch.title = fields.title;
    if (fields.description !== undefined) patch.description = fields.description || null;
    if (fields.visibility !== undefined) patch.visibility = fields.visibility;
    if (fields.priority !== undefined) patch.priority = fields.priority;
    if (fields.dueDate !== undefined) patch.dueDate = fields.dueDate;
    if (fields.dueTime !== undefined) patch.dueTime = fields.dueTime;
    if (fields.remind !== undefined) patch.remind = fields.remind;
    const dueDate = patch.dueDate !== undefined ? patch.dueDate : task.dueDate;
    if (!dueDate) patch.dueTime = null;
    if (!dueDate && task.recurrenceId) {
      const recurrence = await findRecurrence(tx, family.id, task.recurrenceId);
      if (recurrence?.active) throw unprocessable("RECURRENCE_NEEDS_DUE_DATE");
    }
    if (fields.status !== undefined && fields.status !== task.status) {
      patch.status = fields.status;
      patch.completedAt = fields.status === "COMPLETED" ? new Date() : null;
    }

    const updated = await updateTask(tx, { familyId: family.id, taskId, version, patch });
    if (!updated) throw new AppError("CONFLICT", "Task was changed by someone else");

    if (patch.status === "COMPLETED") await logTask(tx, updated, userId, "task.completed");
    if (patch.status && isClosedStatus(patch.status)) {
      await createNextInstance(tx, updated, family, userId);
    }
    await syncDueReminders(tx, updated, family);
    // A task that became private disappears for the others.
    if (patch.visibility && patch.visibility !== task.visibility) {
      await signalTask(tx, { ...updated, visibility: "FAMILY" }, "updated");
    }
    await signalTask(tx, updated, "updated");
    const recurring = await activeRecurrenceIds(tx, family.id, [updated]);
    const [summary] = await toSummaries(tx, [updated], clockFor(family), recurring);
    if (!summary) throw new Error("Task summary is missing");
    return summary;
  });
}

// Deleting a recurring instance also stops the series.
export async function removeTask(db: Database, userId: string, taskId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { task, family } = await lockTaskForMember(tx, userId, taskId);
    await softDeleteTask(tx, family.id, taskId);
    if (task.recurrenceId) {
      await updateRecurrence(tx, {
        familyId: family.id,
        recurrenceId: task.recurrenceId,
        patch: { active: false },
      });
    }
    await cancelPendingNotifications(tx, { subjectId: task.id, eventType: "TASK_DUE_SOON" });
    await cancelPendingNotifications(tx, { subjectId: task.id, eventType: "TASK_ASSIGNED" });
    await signalTask(tx, task, "deleted");
    await logTask(tx, task, userId, "task.deleted");
  });
}

export async function setTaskAssignees(
  db: Database,
  userId: string,
  taskId: string,
  input: z.infer<typeof assigneesSchema>,
): Promise<{ userIds: string[] }> {
  return db.transaction(async (tx) => {
    const { task, family } = await lockTaskForMember(tx, userId, taskId);
    const wanted = [...new Set(input.userIds)];
    const current = await listAssigneeIds(tx, task.id);
    const toAdd = wanted.filter((id) => !current.includes(id));
    const toRemove = current.filter((id) => !wanted.includes(id));
    // Members who already left stay assigned until removed; new ones must be members.
    await requireAssignableUsers(tx, task, toAdd);
    if (task.visibility === "PRIVATE" && wanted.some((id) => id !== task.creatorId)) {
      throw unprocessable("ASSIGNEES_NOT_ALLOWED");
    }

    await removeAssignees(tx, task.id, toRemove);
    if (toRemove.length > 0) {
      await cancelPendingNotifications(tx, {
        subjectId: task.id,
        eventType: "TASK_ASSIGNED",
        recipientUserIds: toRemove,
      });
    }
    const added = await addAssignees(tx, {
      familyId: family.id,
      taskId: task.id,
      userIds: toAdd,
      assignedBy: userId,
    });
    await notifyAssigned(tx, task, added, userId);
    if (added.length > 0) {
      const members = await listActiveMembers(tx, family.id);
      const names = added
        .map((row) => members.find((member) => member.userId === row.userId))
        .filter((member) => member !== undefined)
        .map((member) => personName(member))
        .join(", ");
      await logTask(tx, task, userId, "task.assigned", { assignees: names });
    }
    await syncDueReminders(tx, task, family);
    await signalTask(tx, task, "updated");
    return { userIds: wanted };
  });
}

export async function setTaskRecurrence(
  db: Database,
  userId: string,
  taskId: string,
  input: z.infer<typeof recurrenceSchema>,
): Promise<{ recurrence: RecurrenceRule | null }> {
  return db.transaction(async (tx) => {
    const { task, family } = await lockTaskForMember(tx, userId, taskId);
    const rule = input.recurrence;

    if (!rule) {
      if (task.recurrenceId) {
        await updateRecurrence(tx, {
          familyId: family.id,
          recurrenceId: task.recurrenceId,
          patch: { active: false },
        });
      }
    } else {
      if (!task.dueDate) throw unprocessable("RECURRENCE_NEEDS_DUE_DATE");
      if (task.recurrenceId) {
        await updateRecurrence(tx, {
          familyId: family.id,
          recurrenceId: task.recurrenceId,
          patch: { rrule: serializeRule(rule), startsOn: task.dueDate, active: true },
        });
      } else {
        const recurrence = await insertRecurrence(tx, {
          familyId: family.id,
          rrule: serializeRule(rule),
          startsOn: task.dueDate,
          createdBy: userId,
        });
        await updateTask(tx, {
          familyId: family.id,
          taskId: task.id,
          patch: { recurrenceId: recurrence.id, occurrenceDate: task.dueDate },
        });
      }
    }
    await signalTask(tx, task, "updated");
    return { recurrence: rule ? parseRule(serializeRule(rule)) : null };
  });
}

// ---------------------------------------------------------------- checklist

export async function addChecklistItem(
  db: Database,
  userId: string,
  taskId: string,
  input: z.infer<typeof createChecklistItemSchema>,
): Promise<ChecklistItemDto> {
  return db.transaction(async (tx) => {
    const { task } = await lockTaskForMember(tx, userId, taskId);
    if ((await countChecklistItems(tx, task.id)) >= CHECKLIST_ITEMS_MAX) {
      throw unprocessable("CHECKLIST_LIMIT", { limit: CHECKLIST_ITEMS_MAX });
    }
    const [item] = await insertChecklistItems(tx, [
      { familyId: task.familyId, taskId: task.id, title: input.title },
    ]);
    if (!item) throw new Error("Checklist insert returned no row");
    await signalTask(tx, task, "updated");
    return { id: item.id, title: item.title, isCompleted: item.isCompleted };
  });
}

async function loadChecklistItemForMember(db: DbExecutor, userId: string, itemId: string) {
  const item = await findChecklistItem(db, itemId);
  if (!item) throw new AppError("NOT_FOUND", "Checklist item not found");
  const { task } = await loadTaskForMember(db, userId, item.taskId);
  return { item, task };
}

export async function changeChecklistItem(
  db: Database,
  userId: string,
  itemId: string,
  input: z.infer<typeof updateChecklistItemSchema>,
): Promise<ChecklistItemDto> {
  return db.transaction(async (tx) => {
    const { task } = await loadChecklistItemForMember(tx, userId, itemId);
    const updated = await updateChecklistItem(tx, {
      familyId: task.familyId,
      itemId,
      patch: input,
    });
    if (!updated) throw new AppError("NOT_FOUND", "Checklist item not found");
    await signalTask(tx, task, "updated");
    return { id: updated.id, title: updated.title, isCompleted: updated.isCompleted };
  });
}

export async function removeChecklistItem(
  db: Database,
  userId: string,
  itemId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { task } = await loadChecklistItemForMember(tx, userId, itemId);
    await deleteChecklistItem(tx, task.familyId, itemId);
    await signalTask(tx, task, "updated");
  });
}

// ---------------------------------------------------------------- comments

export async function addComment(
  db: Database,
  userId: string,
  taskId: string,
  input: z.infer<typeof commentSchema>,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const { task } = await loadTaskForMember(tx, userId, taskId);
    const comment = await insertComment(tx, {
      familyId: task.familyId,
      taskId: task.id,
      userId,
      body: input.body,
    });
    await signalTask(tx, task, "updated");
    return { id: comment.id };
  });
}

// Only the author edits or deletes a comment (decision Д).
async function loadOwnComment(db: DbExecutor, userId: string, commentId: string) {
  const comment = await findComment(db, commentId);
  if (!comment) throw new AppError("NOT_FOUND", "Comment not found");
  const { task } = await loadTaskForMember(db, userId, comment.taskId);
  if (comment.userId !== userId) throw new AppError("FORBIDDEN", "Not the comment author");
  return { comment, task };
}

export async function changeComment(
  db: Database,
  userId: string,
  commentId: string,
  input: z.infer<typeof commentSchema>,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const { task } = await loadOwnComment(tx, userId, commentId);
    await updateComment(tx, { familyId: task.familyId, commentId, patch: { body: input.body } });
    await signalTask(tx, task, "updated");
    return { id: commentId };
  });
}

export async function removeComment(
  db: Database,
  userId: string,
  commentId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { task } = await loadOwnComment(tx, userId, commentId);
    await updateComment(tx, {
      familyId: task.familyId,
      commentId,
      patch: { deletedAt: new Date() },
    });
    await signalTask(tx, task, "updated");
  });
}

// ---------------------------------------------------------------- queries

const STATUS_FILTERS: Record<TaskStatusFilter, TaskStatus[]> = {
  open: ["NEW", "IN_PROGRESS"],
  completed: ["COMPLETED"],
  cancelled: ["CANCELLED"],
  all: [...TASK_STATUSES],
};

export async function getTasks(
  db: DbExecutor,
  userId: string,
  familyId: string,
  query: z.infer<typeof taskQuerySchema>,
): Promise<TaskListDto> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const rows = await listTasks(db, {
    familyId,
    userId,
    statuses: STATUS_FILTERS[query.status],
    privateOnly: query.view === "private",
    mine: query.view === "mine",
    assigneeId: query.assigneeId,
    priority: query.priority,
    query: query.query || undefined,
    limit: query.status === "open" ? 300 : 100,
  });
  const clock = clockFor(family);
  const recurring = await activeRecurrenceIds(db, familyId, rows);
  return { today: clock.today, tasks: await toSummaries(db, rows, clock, recurring) };
}

export async function getTask(
  db: DbExecutor,
  userId: string,
  taskId: string,
): Promise<TaskDetailDto> {
  const { task, family } = await loadTaskForMember(db, userId, taskId);
  const clock = clockFor(family);
  const recurring = await activeRecurrenceIds(db, family.id, [task]);
  const [[summary], checklist, comments, recurrence, creator] = await Promise.all([
    toSummaries(db, [task], clock, recurring),
    listChecklistItems(db, task.id),
    listComments(db, task.id),
    task.recurrenceId ? findRecurrence(db, family.id, task.recurrenceId) : null,
    listActiveMembers(db, family.id).then((members) =>
      members.find((member) => member.userId === task.creatorId),
    ),
  ]);
  if (!summary) throw new Error("Task summary is missing");
  return {
    ...summary,
    description: task.description,
    creator: creator ? toPerson(creator) : null,
    createdAt: task.createdAt.toISOString(),
    checklistItems: checklist.map((item) => ({
      id: item.id,
      title: item.title,
      isCompleted: item.isCompleted,
    })),
    comments: comments.map((comment) => ({
      id: comment.id,
      body: comment.body,
      author: toPerson(comment),
      createdAt: comment.createdAt.toISOString(),
      edited: comment.updatedAt.getTime() - comment.createdAt.getTime() > 1000,
      mine: comment.userId === userId,
    })),
    recurrence: recurrence?.active ? parseRule(recurrence.rrule) : null,
    today: clock.today,
  };
}

// Dashboard: open tasks visible to the user that are overdue or due today.
export async function getTaskCounts(
  db: DbExecutor,
  userId: string,
  familyId: string,
): Promise<{ overdue: number; today: number }> {
  const family = await requireFamilyMembership(db, userId, familyId);
  const clock = clockFor(family);
  const rows = await listOpenDueTasks(db, familyId, userId);
  let overdue = 0;
  let today = 0;
  for (const row of rows) {
    const state = dueState(
      { status: row.status, dueDate: row.dueDate, dueTime: shortTime(row.dueTime) },
      clock.today,
      clock.nowTime,
    );
    if (state === "OVERDUE") overdue += 1;
    else if (state === "TODAY") today += 1;
  }
  return { overdue, today };
}

// ---------------------------------------------------------------- snooze

export const SNOOZE_CHOICES = ["HOUR", "TOMORROW"] as const;
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number];

// «Отложить» on a reminder (Phase 12C): this user gets nothing about the task
// before `until`. «Через час» schedules one reminder then; «Завтра» leaves it
// to the next morning's reminders, which an open task keeps getting.
// `key` (the Telegram callback ID) makes a repeated press harmless.
export async function snoozeTaskReminders(
  db: Database,
  userId: string,
  taskId: string,
  choice: SnoozeChoice,
  key: string,
  now: Date = new Date(),
): Promise<{ title: string; until: Date; timeZone: string }> {
  return db.transaction(async (tx) => {
    const { task, family } = await loadTaskForMember(tx, userId, taskId);
    if (isClosedStatus(task.status) || !task.dueDate) {
      throw new AppError("NOT_FOUND", "Task has no reminders");
    }
    const today = todayIn(family.timezone, now);
    const until =
      choice === "HOUR"
        ? new Date(now.getTime() + 60 * 60_000)
        : zonedToUtc(addDays(today, 1), OVERDUE_REMINDER_TIMES[0] ?? "09:00", family.timezone);
    await upsertSnooze(tx, { familyId: family.id, taskId: task.id, userId, until });
    if (choice === "HOUR") {
      await enqueueNotifications(tx, [
        {
          familyId: family.id,
          recipientUserId: userId,
          eventType: task.dueDate < today ? "TASK_OVERDUE" : "TASK_DUE_SOON",
          subjectType: "task",
          subjectId: task.id,
          payload: { taskId: task.id },
          idempotencyKey: `task_snooze:${task.id}:${userId}:${key}`,
          nextAttemptAt: until,
        },
      ]);
    }
    return { title: task.title, until, timeZone: family.timezone };
  });
}
