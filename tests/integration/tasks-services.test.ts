import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { addDays, todayIn } from "@/lib/inventory";
import { notificationOutbox, tasks } from "@/server/db/schema";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import {
  addChecklistItem,
  addComment,
  changeChecklistItem,
  changeComment,
  changeTask,
  createTask,
  getTask,
  getTaskCounts,
  getTasks,
  removeComment,
  removeTask,
  setTaskAssignees,
  setTaskRecurrence,
} from "@/server/services/tasks.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

const defaults = { timezone: "Europe/Moscow", defaultCurrency: "RUB" };
const today = () => todayIn("Europe/Moscow");
const base = {
  visibility: "FAMILY" as const,
  priority: "MEDIUM" as const,
  assigneeIds: [] as string[],
  remind: true,
};

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
  return error as AppError;
}

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, { name: "Семья", ...defaults });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "bob");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  return { anna, bob, family };
}

function outboxFor(taskId: string) {
  return db.select().from(notificationOutbox).where(eq(notificationOutbox.subjectId, taskId));
}

describe("tasks", () => {
  it("assigns another member and queues notifications in the same transaction", async () => {
    const { anna, bob, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        ...base,
        title: "Вынести мусор",
        dueDate: addDays(today(), 2),
        dueTime: "18:00",
        assigneeIds: [bob.id, anna.id],
      },
      null,
    );

    const task = await getTask(db, bob.id, id);
    expect(task.assignees.map((a) => a.userId).sort()).toEqual([anna.id, bob.id].sort());

    const events = await outboxFor(id);
    const assigned = events.filter((e) => e.eventType === "TASK_ASSIGNED");
    // The assigner is not notified about assigning themself.
    expect(assigned.map((e) => e.recipientUserId)).toEqual([bob.id]);
    expect(assigned[0]?.status).toBe("PENDING");
    expect(assigned[0]?.payload).toEqual({ taskId: id });
    const due = events.filter((e) => e.eventType === "TASK_DUE_SOON");
    expect(new Set(due.map((e) => e.recipientUserId))).toEqual(new Set([anna.id, bob.id]));
    // Due 18:00 Moscow (15:00 UTC): 09:00 and 13:00; 3 h, 1 h, 30 min, 10 min
    // before and at 18:00; then more and more often until 22:45.
    const day = addDays(today(), 2);
    expect(
      due
        .filter((e) => e.recipientUserId === bob.id)
        .map((e) => e.nextAttemptAt.toISOString())
        .sort(),
    ).toEqual(
      [
        "06:00",
        "10:00",
        "12:00",
        "14:00",
        "14:30",
        "14:50",
        "15:00",
        "16:30",
        "17:30",
        "18:15",
        "18:45",
        "19:15",
        "19:45",
      ].map((time) => `${day}T${time}:00.000Z`),
    );
  });

  it("lets a member update the status and comment; stale versions conflict", async () => {
    const { anna, bob, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      { ...base, title: "Купить подарок" },
      null,
    );

    const started = await changeTask(db, bob.id, id, { version: 1, status: "IN_PROGRESS" });
    expect(started.status).toBe("IN_PROGRESS");
    await expectAppError(
      changeTask(db, anna.id, id, { version: 1, status: "COMPLETED" }),
      "CONFLICT",
    );

    const done = await changeTask(db, anna.id, id, {
      version: started.version,
      status: "COMPLETED",
    });
    expect(done.completedAt).not.toBeNull();
    const reopened = await changeTask(db, anna.id, id, { version: done.version, status: "NEW" });
    expect(reopened.completedAt).toBeNull();

    const { id: commentId } = await addComment(db, bob.id, id, { body: "Посмотрю вечером" });
    await expectAppError(changeComment(db, anna.id, commentId, { body: "x" }), "FORBIDDEN");
    await changeComment(db, bob.id, commentId, { body: "Посмотрю завтра" });
    let detail = await getTask(db, anna.id, id);
    expect(detail.comments).toMatchObject([{ body: "Посмотрю завтра", mine: false }]);
    expect(detail.commentCount).toBe(1);

    await removeComment(db, bob.id, commentId);
    detail = await getTask(db, anna.id, id);
    expect(detail.comments).toEqual([]);
  });

  it("keeps a checklist without closing the task automatically", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(db, anna.id, family.id, { ...base, title: "Уборка" }, null);
    const item = await addChecklistItem(db, anna.id, id, { title: "Пропылесосить" });
    await changeChecklistItem(db, anna.id, item.id, { isCompleted: true });
    const detail = await getTask(db, anna.id, id);
    expect(detail.checklist).toEqual({ done: 1, total: 1 });
    expect(detail.status).toBe("NEW");
  });

  it("returns the same task for a retried create", async () => {
    const { anna, family } = await setup();
    const input = { ...base, title: "Позвонить бабушке" };
    const first = await createTask(db, anna.id, family.id, input, "task-create-key-1");
    const second = await createTask(db, anna.id, family.id, input, "task-create-key-1");
    expect(second).toEqual({ id: first.id, created: false });
  });

  it("rejects assignees who are not family members", async () => {
    const { anna, family } = await setup();
    const stranger = await createTestUser(db, "stranger");
    await expectAppError(
      createTask(db, anna.id, family.id, { ...base, title: "Т", assigneeIds: [stranger.id] }, null),
      "UNPROCESSABLE",
      "ASSIGNEE_NOT_MEMBER",
    );
  });
});

describe("access", () => {
  it("denies cross-family access even with a known task ID", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(db, anna.id, family.id, { ...base, title: "Секрет" }, null);
    const mallory = await createTestUser(db, "mallory");
    const other = await createFamily(db, mallory.id, { name: "Чужие", ...defaults });

    await expectAppError(getTask(db, mallory.id, id), "NOT_FOUND");
    await expectAppError(changeTask(db, mallory.id, id, { version: 1, title: "x" }), "NOT_FOUND");
    await expectAppError(addComment(db, mallory.id, id, { body: "x" }), "NOT_FOUND");
    await expectAppError(removeTask(db, mallory.id, id), "NOT_FOUND");
    await expectAppError(
      getTasks(db, mallory.id, family.id, { view: "all", status: "open" }),
      "NOT_FOUND",
    );
    expect(
      (await getTasks(db, mallory.id, other.id, { view: "all", status: "all" })).tasks,
    ).toEqual([]);
  });

  it("shows private tasks to their creator only", async () => {
    const { anna, bob, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      { ...base, visibility: "PRIVATE", title: "Подарок для Боба" },
      null,
    );
    await expectAppError(getTask(db, bob.id, id), "NOT_FOUND");
    expect((await getTasks(db, bob.id, family.id, { view: "all", status: "all" })).tasks).toEqual(
      [],
    );
    expect(
      (await getTasks(db, anna.id, family.id, { view: "private", status: "open" })).tasks,
    ).toHaveLength(1);

    await expectAppError(
      setTaskAssignees(db, anna.id, id, { userIds: [bob.id] }),
      "UNPROCESSABLE",
      "ASSIGNEES_NOT_ALLOWED",
    );
  });

  it("lets only the creator make a task private, and only without other assignees", async () => {
    const { anna, bob, family } = await setup();
    const { id } = await createTask(db, anna.id, family.id, { ...base, title: "Общая" }, null);
    await expectAppError(
      changeTask(db, bob.id, id, { version: 1, visibility: "PRIVATE" }),
      "UNPROCESSABLE",
      "ONLY_CREATOR_CAN_MAKE_PRIVATE",
    );
    await setTaskAssignees(db, anna.id, id, { userIds: [bob.id] });
    await expectAppError(
      changeTask(db, anna.id, id, { version: 1, visibility: "PRIVATE" }),
      "UNPROCESSABLE",
      "ASSIGNEES_NOT_ALLOWED",
    );
  });
});

describe("recurrence", () => {
  async function seriesRows(recurrenceId: string) {
    return db.select().from(tasks).where(eq(tasks.recurrenceId, recurrenceId));
  }

  it("creates exactly one next instance, even when closed again or concurrently", async () => {
    const { anna, bob, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        ...base,
        title: "Полить цветы",
        dueDate: today(),
        assigneeIds: [bob.id],
        recurrence: { freq: "DAILY", interval: 2 },
      },
      null,
    );
    await addChecklistItem(db, anna.id, id, { title: "Фикус" });
    const [first] = await db.select().from(tasks).where(eq(tasks.id, id));
    const recurrenceId = first?.recurrenceId ?? "";

    // Two members complete the same instance at once: one wins, one conflicts.
    const results = await Promise.allSettled([
      changeTask(db, anna.id, id, { version: 1, status: "COMPLETED" }),
      changeTask(db, bob.id, id, { version: 1, status: "COMPLETED" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    let rows = await seriesRows(recurrenceId);
    expect(rows).toHaveLength(2);
    const next = rows.find((row) => row.id !== id);
    expect(next?.dueDate).toBe(addDays(today(), 2));
    expect(next?.status).toBe("NEW");
    const nextDetail = await getTask(db, bob.id, next?.id ?? "");
    expect(nextDetail.assignees.map((a) => a.userId)).toEqual([bob.id]);
    expect(nextDetail.checklistItems).toMatchObject([{ title: "Фикус", isCompleted: false }]);
    expect(nextDetail.recurring).toBe(true);

    // Reopening and closing again does not create another instance.
    const done = await getTask(db, anna.id, id);
    const reopened = await changeTask(db, anna.id, id, { version: done.version, status: "NEW" });
    await changeTask(db, anna.id, id, { version: reopened.version, status: "CANCELLED" });
    rows = await seriesRows(recurrenceId);
    expect(rows).toHaveLength(2);
  });

  it("stops the series when the rule is removed or the task is deleted", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        ...base,
        title: "Оплатить интернет",
        dueDate: today(),
        recurrence: { freq: "MONTHLY", interval: 1 },
      },
      null,
    );
    await setTaskRecurrence(db, anna.id, id, { recurrence: null });
    const detail = await getTask(db, anna.id, id);
    expect(detail.recurrence).toBeNull();
    await changeTask(db, anna.id, id, { version: detail.version, status: "COMPLETED" });
    const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
    expect(await seriesRows(row?.recurrenceId ?? "")).toHaveLength(1);

    const { id: weekly } = await createTask(
      db,
      anna.id,
      family.id,
      { ...base, title: "Уборка", dueDate: today(), recurrence: { freq: "WEEKLY", interval: 1 } },
      null,
    );
    await removeTask(db, anna.id, weekly);
    const listed = await getTasks(db, anna.id, family.id, { view: "all", status: "all" });
    expect(listed.tasks.find((t) => t.id === weekly)).toBeUndefined();
  });

  it("requires a due date for a recurring task", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(db, anna.id, family.id, { ...base, title: "Без срока" }, null);
    await expectAppError(
      setTaskRecurrence(db, anna.id, id, { recurrence: { freq: "DAILY", interval: 1 } }),
      "UNPROCESSABLE",
      "RECURRENCE_NEEDS_DUE_DATE",
    );
  });
});

describe("due reminders", () => {
  it("follows due date changes and closing", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      { ...base, title: "Записаться к врачу", dueDate: addDays(today(), 3) },
      null,
    );
    const pending = () =>
      db
        .select()
        .from(notificationOutbox)
        .where(and(eq(notificationOutbox.subjectId, id), eq(notificationOutbox.status, "PENDING")));

    // All-day task: more and more frequent towards the end of the due day
    // (Moscow 09:00 … 22:45 = UTC 06:00 … 19:45).
    const schedule = (day: string) =>
      [
        "06:00",
        "10:00",
        "13:00",
        "15:00",
        "16:30",
        "17:30",
        "18:15",
        "18:45",
        "19:15",
        "19:45",
      ].map((time) => `${day}T${time}:00.000Z`);
    const times = async () => (await pending()).map((e) => e.nextAttemptAt.toISOString()).sort();
    expect(await times()).toEqual(schedule(addDays(today(), 3)));

    const moved = await changeTask(db, anna.id, id, { version: 1, dueDate: addDays(today(), 5) });
    expect(await times()).toEqual(schedule(addDays(today(), 5)));

    // Turning reminders off cancels them; turning them on restores them.
    const off = await changeTask(db, anna.id, id, { version: moved.version, remind: false });
    expect(await pending()).toEqual([]);
    const on = await changeTask(db, anna.id, id, { version: off.version, remind: true });
    expect(await times()).toEqual(schedule(addDays(today(), 5)));

    await changeTask(db, anna.id, id, { version: on.version, status: "COMPLETED" });
    expect(await pending()).toEqual([]);
  });

  it("counts overdue and today's tasks for the dashboard", async () => {
    const { anna, bob, family } = await setup();
    await createTask(
      db,
      anna.id,
      family.id,
      { ...base, title: "Вчера", dueDate: addDays(today(), -1) },
      null,
    );
    await createTask(db, anna.id, family.id, { ...base, title: "Сегодня", dueDate: today() }, null);
    await createTask(
      db,
      bob.id,
      family.id,
      { ...base, visibility: "PRIVATE", title: "Личное", dueDate: today() },
      null,
    );
    expect(await getTaskCounts(db, anna.id, family.id)).toEqual({ overdue: 1, today: 1 });
    expect(await getTaskCounts(db, bob.id, family.id)).toEqual({ overdue: 1, today: 2 });
  });
});
