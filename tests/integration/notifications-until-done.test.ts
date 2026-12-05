import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addDays, todayIn } from "@/lib/inventory";
import { zonedToUtc } from "@/lib/tasks";
import { eventReminders, notificationOutbox, reminders } from "@/server/db/schema";
import { runNotificationJobs } from "@/server/jobs/notifications.job";
import { updateUserSettings } from "@/server/repositories/users.repository";
import { createTelegramLink } from "@/server/services/channels.service";
import { createEvent } from "@/server/services/events.service";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import { getNotifications } from "@/server/services/notifications.service";
import { createReminder, snoozeReminder } from "@/server/services/reminders.service";
import { changeSettings } from "@/server/services/settings.service";
import { addShoppingItem, createShoppingList } from "@/server/services/shopping.service";
import {
  changeTask,
  createTask,
  getTask,
  snoozeTaskReminders,
} from "@/server/services/tasks.service";
import { handleTelegramUpdate } from "@/server/telegram/bot";

import { blockChannels, fakeTelegram } from "./fake-channels";
import { createTestUser, setupTestDatabase } from "./setup-db";

// Phase 12C: reminders until done, «Отложить», quiet hours, new shopping
// items in one message, the morning summary and birthdays.

const { db } = setupTestDatabase();
const ZONE = "Europe/Moscow";
const today = () => todayIn(ZONE);
const at = (day: string, time: string) => zonedToUtc(day, time, ZONE);

let telegram: ReturnType<typeof fakeTelegram>;
let updateId = 5000;

beforeEach(() => {
  telegram = fakeTelegram();
});
afterEach(() => blockChannels());

type Keyboard = { inline_keyboard: { text: string; callback_data?: string }[][] };
const keyboardOf = (index = -1) =>
  telegram.sent().at(index)?.body.reply_markup as Keyboard | undefined;
const callbacks = (keyboard: Keyboard | undefined) =>
  (keyboard?.inline_keyboard ?? []).flat().map((button) => button.callback_data);

const message = (from: number, text: string) => ({
  update_id: (updateId += 1),
  message: {
    message_id: 1,
    from: { id: from, first_name: "Т" },
    chat: { id: from, type: "private" },
    text,
  },
});

const callback = (from: number, data: string, callbackId: string, keyboard?: Keyboard) => ({
  update_id: (updateId += 1),
  callback_query: {
    id: callbackId,
    from: { id: from },
    data,
    message: {
      message_id: 9,
      chat: { id: from, type: "private" },
      reply_markup: keyboard ?? { inline_keyboard: [[{ text: "x", callback_data: data }]] },
    },
  },
});

async function setup() {
  const anna = await createTestUser(db, "Анна");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: ZONE,
    defaultCurrency: "RUB",
  });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "Борис");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  return { anna, bob, family };
}

async function link(userId: string, telegramId: number) {
  const { url } = await createTelegramLink(db, userId);
  const token = new URL(url).searchParams.get("start") ?? "";
  await handleTelegramUpdate(db, message(telegramId, `/start ${token}`));
  telegram.reset();
}

// A task of `userId` with no assignees: its creator gets the reminders.
async function ownTask(userId: string, familyId: string, title: string, dueDate: string) {
  const { id } = await createTask(
    db,
    userId,
    familyId,
    { title, visibility: "FAMILY", priority: "MEDIUM", assigneeIds: [], remind: true, dueDate },
    null,
  );
  return id;
}

const outbox = (eventType: (typeof notificationOutbox.$inferSelect)["eventType"]) =>
  db.select().from(notificationOutbox).where(eq(notificationOutbox.eventType, eventType));

describe("task reminders with buttons", () => {
  it("sends «Сделано» and «Отложить» buttons; «Сделано» closes the task", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7001);
    const day = addDays(today(), 1);
    const id = await ownTask(bob.id, family.id, "Оплатить квартиру", day);

    await runNotificationJobs(db, at(day, "09:05"));
    expect(telegram.texts()).toEqual([expect.stringContaining("Оплатить квартиру")]);
    expect(callbacks(keyboardOf())).toEqual([`ndone:${id}`, `snh:${id}`, `snt:${id}`]);

    await handleTelegramUpdate(db, callback(7001, `ndone:${id}`, "cb-done", keyboardOf()));
    expect((await getTask(db, bob.id, id)).status).toBe("COMPLETED");
    expect(telegram.answers()).toEqual(["Выполнено: Оплатить квартиру"]);
    const edit = telegram.calls.find((call) => call.method === "editMessageReplyMarkup");
    expect(edit?.body.reply_markup).toEqual({
      inline_keyboard: [[{ text: "✓ Сделано", callback_data: "noop" }]],
    });

    // Closed: no further reminders that day.
    await runNotificationJobs(db, at(day, "13:05"));
    expect(telegram.sent()).toHaveLength(1);
  });

  it("«Через час» skips the reminders until then and reminds once at that time", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7002);
    const day = addDays(today(), 1);
    const id = await ownTask(bob.id, family.id, "Позвонить в банк", day);

    const snoozed = await snoozeTaskReminders(db, bob.id, id, "HOUR", "k-1", at(day, "12:30"));
    expect(snoozed.until.toISOString()).toBe(at(day, "13:30").toISOString());
    // A repeated press with the same callback ID adds nothing.
    await snoozeTaskReminders(db, bob.id, id, "HOUR", "k-1", at(day, "12:30"));

    await runNotificationJobs(db, at(day, "13:05"));
    expect(telegram.sent()).toHaveLength(0);
    await runNotificationJobs(db, at(day, "13:31"));
    expect(telegram.texts()).toEqual([expect.stringContaining("Позвонить в банк")]);
  });

  it("answers the snooze button and shows when it will remind", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7003);
    const id = await ownTask(bob.id, family.id, "Купить подарок", addDays(today(), 1));
    await handleTelegramUpdate(db, callback(7003, `snt:${id}`, "cb-snt"));
    expect(telegram.answers()).toEqual(["Напомню завтра в 09:00"]);
    const edit = telegram.calls.find((call) => call.method === "editMessageReplyMarkup");
    expect(JSON.stringify(edit?.body.reply_markup)).toContain("Отложено до завтра, 09:00");
  });
});

describe("reminders until done", () => {
  it("keeps reminding about an open task after its due day", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7101);
    const id = await ownTask(bob.id, family.id, "Сдать показания", addDays(today(), -1));

    await runNotificationJobs(db, at(today(), "13:05"));
    // The same slot again: nothing new.
    await runNotificationJobs(db, at(today(), "13:06"));
    expect(telegram.texts()).toEqual([
      expect.stringMatching(/Задача не выполнена[\s\S]*Сдать показания[\s\S]*Срок был/),
    ]);
    expect(callbacks(keyboardOf())).toContain(`ndone:${id}`);
    // Between slots nothing is sent.
    await runNotificationJobs(db, at(today(), "14:00"));
    expect(telegram.sent()).toHaveLength(1);

    const task = await getTask(db, bob.id, id);
    await changeTask(db, bob.id, id, { version: task.version, status: "COMPLETED" });
    await runNotificationJobs(db, at(today(), "17:05"));
    expect(telegram.sent()).toHaveLength(1);
  });

  it("does not remind about tasks with reminders turned off", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7102);
    await createTask(
      db,
      bob.id,
      family.id,
      {
        title: "Без напоминаний",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [],
        remind: false,
        dueDate: addDays(today(), -1),
      },
      null,
    );
    await runNotificationJobs(db, at(today(), "09:05"));
    expect(telegram.sent()).toHaveLength(0);
  });
});

describe("quiet hours", () => {
  it("holds Telegram until the morning but shows the notification in the app at once", async () => {
    const { anna, bob, family } = await setup();
    await link(bob.id, 7201);
    await updateUserSettings(db, bob.id, { quietHoursEnabled: true });
    await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Забрать посылку",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [bob.id],
        remind: false,
      },
      null,
    );
    const night = addDays(today(), 1);

    await runNotificationJobs(db, at(night, "01:00"));
    expect(telegram.sent()).toHaveLength(0);
    expect((await getNotifications(db, bob.id)).items).toHaveLength(1);
    const [held] = await outbox("TASK_ASSIGNED");
    expect(held?.status).toBe("RETRY");
    expect(held?.attempts).toBe(0);
    expect(held?.nextAttemptAt.toISOString()).toBe(at(night, "08:00").toISOString());

    await runNotificationJobs(db, at(night, "08:01"));
    expect(telegram.texts()).toEqual([expect.stringContaining("Забрать посылку")]);
    // Still one in-app notification.
    expect((await getNotifications(db, bob.id)).items).toHaveLength(1);
  });

  it("drops due-date reminders that fall into quiet hours", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7202);
    await changeSettings(db, bob.id, {
      quietHoursEnabled: true,
      quietStart: "22:00",
      quietEnd: "08:00",
    });
    const day = addDays(today(), 1);
    await ownTask(bob.id, family.id, "Полить цветы", day);

    await runNotificationJobs(db, at(day, "22:20"));
    expect(telegram.sent()).toHaveLength(0);
    const rows = await outbox("TASK_DUE_SOON");
    expect(rows.filter((row) => row.status !== "CANCELLED")).toHaveLength(
      // 22:45 has not come yet.
      1,
    );
  });

  it("rejects empty quiet hours", async () => {
    const user = await createTestUser(db);
    await expect(
      changeSettings(db, user.id, { quietStart: "08:00", quietEnd: "08:00" }),
    ).rejects.toMatchObject({ code: "UNPROCESSABLE" });
  });
});

describe("new shopping items", () => {
  it("sends the other members one message with everything added", async () => {
    const { anna, bob, family } = await setup();
    await link(bob.id, 7301);
    await link(anna.id, 7302);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    const start = new Date();
    await addShoppingItem(
      db,
      anna.id,
      list.id,
      { name: "Молоко", quantity: "2", unit: "l", note: null },
      null,
    );
    await addShoppingItem(db, anna.id, list.id, { name: "Хлеб", quantity: "1", note: null }, null);

    const rows = await outbox("SHOPPING_ADDED");
    expect(rows.map((row) => row.recipientUserId)).toEqual([bob.id]);

    await runNotificationJobs(db, new Date(start.getTime() + 60_000));
    expect(telegram.sent()).toHaveLength(0);
    await runNotificationJobs(db, new Date(start.getTime() + 6 * 60_000));
    expect(telegram.texts()).toEqual([
      "<b>Новое в списке «Продукты»</b>\nАнна: Молоко 2 л, Хлеб\nВсего купить: 2",
    ]);
    expect(telegram.sent()[0]?.body.chat_id).toBe(7301);
    expect(callbacks(keyboardOf())).toEqual([`list:${list.id}`]);

    // «Показать список с ✓» sends the list screen with a buy button per item.
    await handleTelegramUpdate(db, callback(7301, `list:${list.id}`, "cb-list"));
    expect(callbacks(keyboardOf()).filter((data) => data?.startsWith("sb:"))).toHaveLength(2);
    expect(callbacks(keyboardOf())).toContain(`sl:${list.id}`);
  });

  it("respects a member who turned the messages off", async () => {
    const { anna, bob, family } = await setup();
    await link(bob.id, 7303);
    await changeSettings(db, bob.id, { shoppingAlerts: false });
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    const start = new Date();
    await addShoppingItem(db, anna.id, list.id, { name: "Сыр", quantity: "1", note: null }, null);
    await runNotificationJobs(db, new Date(start.getTime() + 6 * 60_000));
    expect(telegram.sent()).toHaveLength(0);
  });
});

describe("morning summary", () => {
  it("sends what matters today once, and nothing when nothing matters", async () => {
    const { anna, bob, family } = await setup();
    await link(bob.id, 7401);
    await link(anna.id, 7402);
    await updateUserSettings(db, bob.id, { digestEnabled: true });
    await updateUserSettings(db, anna.id, { digestEnabled: true });
    const id = await ownTask(bob.id, family.id, "Записаться к врачу", today());

    await runNotificationJobs(db, at(today(), "08:05"));
    await runNotificationJobs(db, at(today(), "08:10"));
    const digests = telegram
      .sent()
      .filter((call) => String(call.body.text).includes("Доброе утро"));
    expect(digests).toHaveLength(1);
    expect(digests[0]?.body.chat_id).toBe(7401);
    expect(String(digests[0]?.body.text)).toContain("Записаться к врачу — сегодня");
    expect(callbacks(digests[0]?.body.reply_markup as Keyboard)).toEqual([`done:${id}`]);
    // Anna had nothing important: her summary was cancelled, not sent.
    const rows = await outbox("DAILY_DIGEST");
    expect(rows.find((row) => row.recipientUserId === anna.id)?.status).toBe("CANCELLED");
    // The summary is not copied to the in-app inbox.
    expect((await getNotifications(db, bob.id)).items).toHaveLength(0);
  });
});

describe("birthdays", () => {
  it("reminds the whole family and schedules reminders added by the migration", async () => {
    const { anna, bob, family } = await setup();
    const day = addDays(today(), 3);
    const { id } = await createEvent(db, anna.id, family.id, {
      title: "Мама",
      kind: "BIRTHDAY",
      visibility: "FAMILY",
      allDay: false,
      participantIds: [],
      reminders: [0],
      showAge: false,
      startDate: `1960-${day.slice(5)}`,
    });
    await runNotificationJobs(db, at(day, "09:01"));
    const rows = await outbox("EVENT_REMINDER");
    expect(new Set(rows.map((row) => row.recipientUserId))).toEqual(new Set([anna.id, bob.id]));

    // As the Phase 12C migration adds them: no next time yet.
    await db
      .insert(eventReminders)
      .values({ familyId: family.id, eventId: id, offsetMinutes: 10080 });
    await runNotificationJobs(db);
    const [weekBefore] = await db
      .select()
      .from(eventReminders)
      .where(and(eq(eventReminders.eventId, id), eq(eventReminders.offsetMinutes, 10080)));
    expect(weekBefore?.nextFireAt).not.toBeNull();
  });
});

describe("personal reminders", () => {
  it("snoozes from the button and acknowledges «Готово»", async () => {
    const { bob, family } = await setup();
    await link(bob.id, 7501);
    const day = addDays(today(), 1);
    const created = await createReminder(db, bob.id, family.id, {
      title: "Выключить духовку",
      date: day,
      time: "12:00",
    });
    await runNotificationJobs(db, at(day, "12:01"));
    expect(callbacks(keyboardOf())).toEqual([
      `rdone:${created.id}`,
      `rsnh:${created.id}`,
      `rsnt:${created.id}`,
    ]);

    const snoozed = await snoozeReminder(db, bob.id, created.id, "HOUR", at(day, "12:02"));
    expect(snoozed.until.toISOString()).toBe(at(day, "13:02").toISOString());
    const [row] = await db.select().from(reminders).where(eq(reminders.id, created.id));
    expect(row?.status).toBe("ACTIVE");
    await runNotificationJobs(db, at(day, "13:03"));
    expect(telegram.sent()).toHaveLength(2);

    await handleTelegramUpdate(db, callback(7501, `rdone:${created.id}`, "cb-rdone"));
    expect(telegram.answers()).toEqual(["Готово: Выключить духовку"]);
  });
});
