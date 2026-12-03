import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AppError } from "@/lib/errors/app-error";
import { addDays, todayIn } from "@/lib/inventory";
import { localParts } from "@/lib/calendar";
import { eventReminders, events, notifications, reminders } from "@/server/db/schema";
import { runNotificationJobs } from "@/server/jobs/notifications.job";
import {
  changeEvent,
  createEvent,
  getEvent,
  getEvents,
  removeEvent,
} from "@/server/services/events.service";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import { getNotifications, markRead } from "@/server/services/notifications.service";
import { createReminder, getReminders } from "@/server/services/reminders.service";
import { changeTask, createTask } from "@/server/services/tasks.service";

import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

async function expectAppError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (reason) expect((error as AppError).details?.[0]).toMatchObject({ reason });
}

async function setup(timezone = "Europe/Moscow") {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone,
    defaultCurrency: "RUB",
  });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "bob");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  return { anna, bob, family, today: todayIn(timezone) };
}

const event = (overrides: Record<string, unknown>) => ({
  title: "Событие",
  kind: "EVENT" as const,
  visibility: "FAMILY" as const,
  allDay: false,
  participantIds: [] as string[],
  reminders: [] as number[],
  showAge: false,
  startDate: "2030-01-01",
  ...overrides,
});

describe("time zones", () => {
  it("stores timed events in UTC and shows them in the family time zone", async () => {
    const { anna, family } = await setup("Europe/Moscow");
    const { id } = await createEvent(
      db,
      anna.id,
      family.id,
      event({ title: "Врач", startDate: "2030-03-10", startTime: "09:00", endTime: "10:30" }),
    );
    const [row] = await db.select().from(events).where(eq(events.id, id));
    expect(row?.startAt?.toISOString()).toBe("2030-03-10T06:00:00.000Z");
    const { occurrences } = await getEvents(db, anna.id, family.id, {
      from: "2030-03-10",
      to: "2030-03-10",
    });
    expect(occurrences).toMatchObject([
      { title: "Врач", startDate: "2030-03-10", startTime: "09:00", endTime: "10:30" },
    ]);
  });

  it("never shifts all-day events, whatever the time zone", async () => {
    for (const timezone of ["Pacific/Auckland", "America/Los_Angeles"]) {
      const { anna, family } = await setup(timezone);
      await createEvent(
        db,
        anna.id,
        family.id,
        event({ title: "Отпуск", allDay: true, startDate: "2030-07-01", endDate: "2030-07-03" }),
      );
      const { occurrences } = await getEvents(db, anna.id, family.id, {
        from: "2030-06-01",
        to: "2030-07-31",
      });
      expect(occurrences).toMatchObject([
        { title: "Отпуск", allDay: true, startDate: "2030-07-01", endDate: "2030-07-03" },
      ]);
    }
  });

  it("keeps the wall-clock time of a recurring event across DST changes", async () => {
    const { anna, family } = await setup("Europe/Berlin");
    await createEvent(
      db,
      anna.id,
      family.id,
      event({
        title: "Йога",
        startDate: "2030-03-18",
        startTime: "09:00",
        recurrence: { freq: "WEEKLY", interval: 1 },
      }),
    );
    const { occurrences } = await getEvents(db, anna.id, family.id, {
      from: "2030-03-18",
      to: "2030-04-08",
    });
    expect(occurrences.map((o) => [o.startDate, o.startTime])).toEqual([
      ["2030-03-18", "09:00"],
      ["2030-03-25", "09:00"],
      ["2030-04-01", "09:00"],
      ["2030-04-08", "09:00"],
    ]);
    // 09:00 CET = 08:00 UTC; 09:00 CEST = 07:00 UTC.
    expect(occurrences[0]?.startAt).toBe("2030-03-18T08:00:00.000Z");
    expect(occurrences[2]?.startAt).toBe("2030-04-01T07:00:00.000Z");
  });

  it("repeats birthdays yearly and shows the age", async () => {
    const { anna, family } = await setup();
    await createEvent(
      db,
      anna.id,
      family.id,
      event({ title: "Бабушка", kind: "BIRTHDAY", startDate: "1950-02-28", showAge: true }),
    );
    const { occurrences } = await getEvents(db, anna.id, family.id, {
      from: "2030-02-01",
      to: "2030-03-01",
    });
    expect(occurrences).toMatchObject([
      { title: "Бабушка", kind: "BIRTHDAY", startDate: "2030-02-28", age: 80 },
    ]);
  });
});

describe("recurring edits", () => {
  async function daily() {
    const ctx = await setup();
    const { id } = await createEvent(
      db,
      ctx.anna.id,
      ctx.family.id,
      event({
        title: "Прогулка",
        startDate: "2030-05-01",
        startTime: "18:00",
        recurrence: { freq: "DAILY", interval: 1 },
      }),
    );
    const titles = async () =>
      (
        await getEvents(db, ctx.anna.id, ctx.family.id, { from: "2030-05-01", to: "2030-05-07" })
      ).occurrences.map((o) => `${o.startDate} ${o.startTime} ${o.title}`);
    return { ...ctx, id, titles };
  }

  const edit = (overrides: Record<string, unknown>) =>
    event({
      title: "Прогулка",
      startTime: "18:00",
      recurrence: { freq: "DAILY", interval: 1 },
      ...overrides,
    });

  it("requires an occurrence for a recurring series", async () => {
    const { anna, id } = await daily();
    await expectAppError(
      changeEvent(db, anna.id, id, {
        ...edit({ startDate: "2030-05-03" }),
        version: 1,
        scope: "ALL",
      }),
      "UNPROCESSABLE",
      "OCCURRENCE_REQUIRED",
    );
  });

  it("changes only one occurrence", async () => {
    const { anna, id, titles } = await daily();
    await changeEvent(db, anna.id, id, {
      ...edit({ title: "Парк", startDate: "2030-05-03", startTime: "19:00" }),
      version: 1,
      scope: "THIS_OCCURRENCE",
      occurrenceDate: "2030-05-03",
    });
    expect(await titles()).toEqual([
      "2030-05-01 18:00 Прогулка",
      "2030-05-02 18:00 Прогулка",
      "2030-05-03 19:00 Парк",
      "2030-05-04 18:00 Прогулка",
      "2030-05-05 18:00 Прогулка",
      "2030-05-06 18:00 Прогулка",
      "2030-05-07 18:00 Прогулка",
    ]);
    const detail = await getEvent(db, anna.id, id, "2030-05-03");
    expect(detail.title).toBe("Парк");
  });

  it("splits the series for this and future occurrences", async () => {
    const { anna, id, titles } = await daily();
    const result = await changeEvent(db, anna.id, id, {
      ...edit({ title: "Бег", startDate: "2030-05-05", startTime: "07:00" }),
      version: 1,
      scope: "THIS_AND_FUTURE",
      occurrenceDate: "2030-05-05",
    });
    expect(result.id).not.toBe(id);
    expect(await titles()).toEqual([
      "2030-05-01 18:00 Прогулка",
      "2030-05-02 18:00 Прогулка",
      "2030-05-03 18:00 Прогулка",
      "2030-05-04 18:00 Прогулка",
      "2030-05-05 07:00 Бег",
      "2030-05-06 07:00 Бег",
      "2030-05-07 07:00 Бег",
    ]);
  });

  it("changes all occurrences, moving the series with the edited one", async () => {
    const { anna, id, titles } = await daily();
    // Editing the 3rd occurrence to the 4th moves every occurrence by a day.
    await changeEvent(db, anna.id, id, {
      ...edit({ title: "Вечер", startDate: "2030-05-04", startTime: "20:00" }),
      version: 1,
      scope: "ALL",
      occurrenceDate: "2030-05-03",
    });
    const list = await titles();
    expect(list[0]).toBe("2030-05-02 20:00 Вечер");
    expect(list).toHaveLength(6);
  });

  it("deletes one occurrence or the rest of the series", async () => {
    const { anna, id, titles } = await daily();
    await removeEvent(db, anna.id, id, { scope: "THIS_OCCURRENCE", occurrenceDate: "2030-05-02" });
    await removeEvent(db, anna.id, id, { scope: "THIS_AND_FUTURE", occurrenceDate: "2030-05-05" });
    expect(await titles()).toEqual([
      "2030-05-01 18:00 Прогулка",
      "2030-05-03 18:00 Прогулка",
      "2030-05-04 18:00 Прогулка",
    ]);
    await expectAppError(getEvent(db, anna.id, id, "2030-05-02"), "NOT_FOUND");
  });

  it("rejects stale versions", async () => {
    const { anna, bob, id } = await daily();
    await changeEvent(db, bob.id, id, {
      ...edit({ title: "Б", startDate: "2030-05-01" }),
      version: 1,
      scope: "ALL",
      occurrenceDate: "2030-05-01",
    });
    await expectAppError(
      changeEvent(db, anna.id, id, {
        ...edit({ title: "А", startDate: "2030-05-01" }),
        version: 1,
        scope: "ALL",
        occurrenceDate: "2030-05-01",
      }),
      "CONFLICT",
    );
  });
});

describe("access", () => {
  it("hides private and foreign events", async () => {
    const { anna, bob, family } = await setup();
    const { id: privateId } = await createEvent(
      db,
      anna.id,
      family.id,
      event({ title: "Сюрприз", visibility: "PRIVATE", allDay: true, startDate: "2030-01-05" }),
    );
    await expectAppError(getEvent(db, bob.id, privateId, undefined), "NOT_FOUND");
    const range = { from: "2030-01-01", to: "2030-01-31" };
    expect((await getEvents(db, bob.id, family.id, range)).occurrences).toEqual([]);

    const mallory = await createTestUser(db, "mallory");
    await createFamily(db, mallory.id, { name: "Чужие", timezone: "UTC", defaultCurrency: "RUB" });
    await expectAppError(getEvent(db, mallory.id, privateId, undefined), "NOT_FOUND");
    await expectAppError(getEvents(db, mallory.id, family.id, range), "NOT_FOUND");
    await expectAppError(
      createEvent(
        db,
        anna.id,
        family.id,
        event({ participantIds: [mallory.id], startTime: "10:00" }),
      ),
      "UNPROCESSABLE",
      "PARTICIPANT_NOT_MEMBER",
    );
  });
});

describe("reminders and the worker", () => {
  it("delivers an event reminder once, even with two workers at the same time", async () => {
    const { anna, bob, family, today } = await setup();
    const day = addDays(today, 2);
    const { id } = await createEvent(
      db,
      anna.id,
      family.id,
      event({
        title: "Родительское собрание",
        startDate: day,
        startTime: "18:00",
        participantIds: [anna.id, bob.id],
        reminders: [60],
      }),
    );
    const [reminder] = await db.select().from(eventReminders).where(eq(eventReminders.eventId, id));
    // 18:00 Moscow minus one hour = 14:00 UTC.
    expect(reminder?.nextFireAt?.toISOString()).toBe(`${day}T14:00:00.000Z`);

    const fireTime = new Date(`${day}T14:00:30Z`);
    await Promise.all([runNotificationJobs(db, fireTime), runNotificationJobs(db, fireTime)]);
    await Promise.all([runNotificationJobs(db, fireTime), runNotificationJobs(db, fireTime)]);

    for (const user of [anna, bob]) {
      const inbox = await getNotifications(db, user.id);
      expect(inbox.items).toMatchObject([
        { type: "EVENT_REMINDER", title: "Родительское собрание", read: false },
      ]);
      expect(inbox.items[0]?.link).toBe(`/calendar/events/${id}?date=${day}`);
    }
    const [after] = await db.select().from(eventReminders).where(eq(eventReminders.eventId, id));
    expect(after?.nextFireAt).toBeNull();
  });

  it("moves a recurring reminder to the next occurrence and skips cancelled ones", async () => {
    const { anna, family, today } = await setup();
    const start = addDays(today, 1);
    const { id } = await createEvent(
      db,
      anna.id,
      family.id,
      event({
        title: "Тренировка",
        startDate: start,
        startTime: "10:00",
        recurrence: { freq: "DAILY", interval: 1 },
        reminders: [10],
      }),
    );
    await removeEvent(db, anna.id, id, {
      scope: "THIS_OCCURRENCE",
      occurrenceDate: addDays(start, 1),
    });
    const next = async () =>
      (await db.select().from(eventReminders).where(eq(eventReminders.eventId, id)))[0];
    expect((await next())?.nextOccurrenceDate).toBe(start);

    await runNotificationJobs(db, new Date(`${start}T06:51:00Z`));
    // The cancelled occurrence is skipped.
    expect((await next())?.nextOccurrenceDate).toBe(addDays(start, 2));
    expect((await getNotifications(db, anna.id)).items).toHaveLength(1);
  });

  it("delivers escalating task reminders until the task is completed", async () => {
    const { anna, family, today } = await setup();
    const day = addDays(today, 1);
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Сдать отчёт",
        visibility: "FAMILY",
        priority: "HIGH",
        assigneeIds: [],
        remind: true,
        dueDate: day,
      },
      null,
    );
    // 09:00 and 13:00 Moscow, each delivered while it is fresh.
    await runNotificationJobs(db, new Date(`${day}T06:05:00Z`));
    await runNotificationJobs(db, new Date(`${day}T10:05:00Z`));
    expect((await getNotifications(db, anna.id)).items).toHaveLength(2);

    await changeTask(db, anna.id, id, { version: 1, status: "COMPLETED" });
    await runNotificationJobs(db, new Date(`${day}T20:45:00Z`));
    const inbox = await getNotifications(db, anna.id);
    expect(inbox.items).toHaveLength(2);
    expect(inbox.unread).toBe(2);
    await markRead(db, anna.id, {});
    expect((await getNotifications(db, anna.id)).unread).toBe(0);
  });

  it("delivers a standalone reminder to its author only", async () => {
    const { anna, bob, family, today } = await setup();
    const day = addDays(today, 1);
    const created = await createReminder(db, anna.id, family.id, {
      title: "Позвонить маме",
      date: day,
      time: "12:00",
    });
    expect(await getReminders(db, bob.id, family.id)).toEqual([]);
    await expectAppError(
      createReminder(db, anna.id, family.id, {
        title: "Вчера",
        date: addDays(today, -1),
        time: "12:00",
      }),
      "UNPROCESSABLE",
      "REMINDER_IN_PAST",
    );

    await runNotificationJobs(db, new Date(`${day}T09:00:10Z`));
    expect((await getNotifications(db, anna.id)).items).toMatchObject([
      { type: "REMINDER", title: "Позвонить маме" },
    ]);
    expect((await getNotifications(db, bob.id)).items).toEqual([]);
    const [row] = await db.select().from(reminders).where(eq(reminders.id, created.id));
    expect(row?.status).toBe("SENT");
    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(localParts(new Date(created.remindAt), "Europe/Moscow")).toEqual({
      date: day,
      time: "12:00",
    });
  });
});
