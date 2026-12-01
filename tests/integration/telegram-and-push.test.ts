import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { POST as webhook } from "@/app/api/v1/webhooks/telegram/route";
import {
  notificationDeliveries,
  notificationOutbox,
  pushSubscriptions,
  shoppingItems,
  telegramConnections,
} from "@/server/db/schema";
import { runNotificationJobs } from "@/server/jobs/notifications.job";
import {
  createTelegramLink,
  getChannelStatus,
  savePushSubscription,
  setChannelPreference,
} from "@/server/services/channels.service";
import { createFamily } from "@/server/services/families.service";
import {
  acceptFamilyInvitation,
  createFamilyInvitation,
} from "@/server/services/invitations.service";
import { getNotifications } from "@/server/services/notifications.service";
import { createShoppingList, getShoppingList } from "@/server/services/shopping.service";
import { createTask, getTask } from "@/server/services/tasks.service";
import { handleTelegramUpdate } from "@/server/telegram/bot";
import { upsertUserFromTelegram } from "@/server/repositories/users.repository";

import { blockChannels, fakePush, fakeTelegram } from "./fake-channels";
import { createTestUser, setupTestDatabase } from "./setup-db";

const { db } = setupTestDatabase();

let telegram: ReturnType<typeof fakeTelegram>;
let updateId = 1000;

beforeEach(() => {
  telegram = fakeTelegram();
});
afterEach(() => blockChannels());

const message = (from: number, text: string, id = (updateId += 1)) => ({
  update_id: id,
  message: {
    message_id: 1,
    from: { id: from, first_name: "Т" },
    chat: { id: from, type: "private" },
    text,
  },
});

const callback = (from: number, data: string, callbackId: string, id = (updateId += 1)) => ({
  update_id: id,
  callback_query: {
    id: callbackId,
    from: { id: from },
    data,
    message: {
      message_id: 7,
      chat: { id: from, type: "private" },
      reply_markup: { inline_keyboard: [[{ text: "x", callback_data: data }]] },
    },
  },
});

async function setup() {
  const anna = await createTestUser(db, "anna");
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const invite = await createFamilyInvitation(db, anna.id, family.id, { expiresInHours: 72 });
  const bob = await createTestUser(db, "bob");
  await acceptFamilyInvitation(db, bob.id, invite.token);
  return { anna, bob, family };
}

async function link(userId: string, telegramId: number) {
  const { url } = await createTelegramLink(db, userId);
  const token = new URL(url).searchParams.get("start") ?? "";
  await handleTelegramUpdate(db, message(telegramId, `/start ${token}`));
  return { url, token };
}

describe("account linking", () => {
  it("links with a one-time token and ignores redelivered updates", async () => {
    const { anna } = await setup();
    const { url, token } = await link(anna.id, 5001);
    expect(url).toMatch(/^https:\/\/t\.me\/familyhub_test_bot\?start=[A-Za-z0-9_-]{32}$/);
    expect(telegram.texts().at(-1)).toContain("Готово");
    expect((await getChannelStatus(db, anna.id)).telegram.connected).toBe(true);

    // The token works once.
    const other = await createTestUser(db, "other");
    await handleTelegramUpdate(db, message(5002, `/start ${token}`));
    expect(telegram.texts().at(-1)).toContain("недействительна");
    expect((await getChannelStatus(db, other.id)).telegram.connected).toBe(false);

    // The same update delivered twice is handled once.
    const repeated = message(5001, "/help");
    await handleTelegramUpdate(db, repeated);
    await handleTelegramUpdate(db, repeated);
    expect(telegram.texts().filter((text) => text.includes("/shopping"))).toHaveLength(1);
  });

  it("refuses a link for a different Telegram account than the one used to sign in", async () => {
    const user = await upsertUserFromTelegram(db, {
      telegramSub: `sub-${Date.now()}`,
      telegramUserId: 7001,
      firstName: "Вера",
    });
    const { url } = await createTelegramLink(db, user.id);
    const token = new URL(url).searchParams.get("start") ?? "";
    await handleTelegramUpdate(db, message(7002, `/start ${token}`));
    expect(telegram.texts().at(-1)).toContain("другого Telegram-аккаунта");
    expect(await db.select().from(telegramConnections)).toEqual([]);
  });

  it("answers unlinked users with instructions only", async () => {
    await handleTelegramUpdate(db, message(9001, "/shopping"));
    expect(telegram.texts()).toEqual([expect.stringContaining("подключите Telegram")]);
  });
});

describe("bot commands", () => {
  it("adds and buys shopping items once per press", async () => {
    const { anna, family } = await setup();
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    await link(anna.id, 5101);

    await handleTelegramUpdate(db, message(5101, "/add молоко"));
    expect(telegram.texts().at(-1)).toBe("Добавлено в «Продукты»: молоко");
    const [item] = (await getShoppingList(db, anna.id, list.id)).items;
    expect(item?.name).toBe("молоко");

    await handleTelegramUpdate(db, message(5101, "/shopping"));
    const keyboard = telegram.sent().at(-1)?.body.reply_markup as {
      inline_keyboard: { callback_data: string }[][];
    };
    expect(keyboard.inline_keyboard[0]?.[0]?.callback_data).toBe(`buy:${item?.id}`);

    // Two deliveries of the same press (different update IDs, same callback).
    await handleTelegramUpdate(db, callback(5101, `buy:${item?.id}`, "cb-1"));
    await handleTelegramUpdate(db, callback(5101, `buy:${item?.id}`, "cb-1"));
    const rows = await db.select().from(shoppingItems).where(eq(shoppingItems.listId, list.id));
    expect(rows.map((row) => row.status)).toEqual(["PURCHASED"]);
    expect(telegram.answers()[0]).toBe("Куплено: молоко");
  });

  it("completes a task from the button", async () => {
    const { anna, family } = await setup();
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Вынести мусор",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [],
        remind: true,
      },
      null,
    );
    await link(anna.id, 5201);
    await handleTelegramUpdate(db, message(5201, "/tasks"));
    expect(telegram.texts().at(-1)).toContain("Вынести мусор");
    await handleTelegramUpdate(db, callback(5201, `done:${id}`, "cb-2"));
    expect((await getTask(db, anna.id, id)).status).toBe("COMPLETED");
  });

  it("does not act on records the linked user cannot access", async () => {
    const { anna, family } = await setup();
    const list = await createShoppingList(db, anna.id, family.id, { title: "Чужой" });
    const mallory = await createTestUser(db, "mallory");
    await createFamily(db, mallory.id, { name: "М", timezone: "UTC", defaultCurrency: "RUB" });
    await link(mallory.id, 5301);
    await handleTelegramUpdate(db, callback(5301, `addto:${list.id}`, "cb-3"));
    expect((await getShoppingList(db, anna.id, list.id)).items).toEqual([]);
  });
});

describe("notification channels", () => {
  async function assignToBob() {
    const ctx = await setup();
    await link(ctx.bob.id, 6001);
    telegram.reset();
    await createTask(
      db,
      ctx.anna.id,
      ctx.family.id,
      {
        title: "Купить хлеб",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [ctx.bob.id],
        remind: true,
      },
      null,
    );
    return ctx;
  }

  it("sends to Telegram once, even when the event is processed again", async () => {
    const { bob } = await assignToBob();
    await runNotificationJobs(db, new Date());
    await runNotificationJobs(db, new Date());
    expect(telegram.texts()).toEqual([expect.stringContaining("Купить хлеб")]);
    expect(telegram.sent()[0]?.body.chat_id).toBe(6001);
    expect((await getNotifications(db, bob.id)).items).toHaveLength(1);
  });

  it("retries temporary failures and stops messaging users who blocked the bot", async () => {
    const { bob } = await assignToBob();
    telegram.fail("sendMessage", 500, "Internal Server Error");
    const now = new Date();
    await runNotificationJobs(db, now);
    const [event] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.eventType, "TASK_ASSIGNED"));
    expect(event?.status).toBe("RETRY");
    const [failure] = await db.select().from(notificationDeliveries);
    expect(failure).toMatchObject({ status: "FAILED", errorCode: "TELEGRAM_500" });
    expect((await getChannelStatus(db, bob.id)).failures).toHaveLength(1);

    telegram.heal("sendMessage");
    await runNotificationJobs(db, new Date(now.getTime() + 2 * 60_000));
    const [retried] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, event?.id ?? ""));
    expect(retried?.status).toBe("SENT");
    // The in-app copy was written once.
    expect((await getNotifications(db, bob.id)).items).toHaveLength(1);

    // Blocked: Telegram answers 403; the connection is marked and skipped later.
    const ctx = await setup();
    await link(ctx.bob.id, 6002);
    telegram.fail("sendMessage", 403, "Forbidden: bot was blocked by the user");
    await createTask(
      db,
      ctx.anna.id,
      ctx.family.id,
      {
        title: "Ещё",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [ctx.bob.id],
        remind: true,
      },
      null,
    );
    await runNotificationJobs(db, new Date(now.getTime() + 3 * 60_000));
    const [connection] = await db
      .select()
      .from(telegramConnections)
      .where(eq(telegramConnections.userId, ctx.bob.id));
    expect(connection?.blockedAt).not.toBeNull();
  });

  it("respects a disabled channel", async () => {
    const ctx = await setup();
    await link(ctx.bob.id, 6101);
    await setChannelPreference(db, ctx.bob.id, { channel: "TELEGRAM", enabled: false });
    telegram.reset();
    await createTask(
      db,
      ctx.anna.id,
      ctx.family.id,
      {
        title: "Тихо",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [ctx.bob.id],
        remind: true,
      },
      null,
    );
    await runNotificationJobs(db, new Date());
    expect(telegram.sent()).toEqual([]);
    expect((await getNotifications(db, ctx.bob.id)).items).toHaveLength(1);
  });

  it("delivers Web Push and deactivates gone subscriptions", async () => {
    const push = fakePush();
    const ctx = await setup();
    const subscription = {
      endpoint: "https://push.example.com/send/abc",
      keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
    };
    await savePushSubscription(db, ctx.bob.id, subscription, "test-agent");
    await createTask(
      db,
      ctx.anna.id,
      ctx.family.id,
      {
        title: "Пуш",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [ctx.bob.id],
        remind: true,
      },
      null,
    );
    await runNotificationJobs(db, new Date());
    expect(push.sent).toEqual([subscription.endpoint]);

    push.failWith(410);
    await createTask(
      db,
      ctx.anna.id,
      ctx.family.id,
      {
        title: "Пуш 2",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [ctx.bob.id],
        remind: true,
      },
      null,
    );
    await runNotificationJobs(db, new Date());
    const [row] = await db.select().from(pushSubscriptions);
    expect(row).toMatchObject({ active: false, lastErrorCode: "PUSH_410" });
  });
});

describe("webhook", () => {
  const call = (body: unknown, secret?: string) =>
    webhook(
      new Request("http://localhost:3000/api/v1/webhooks/telegram", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}),
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({}) },
    );

  it("verifies the secret header and deduplicates updates", async () => {
    const update = message(8001, "/help");
    expect((await call(update)).status).toBe(401);
    expect((await call(update, "wrong-secret-0123456789")).status).toBe(401);
    expect(telegram.sent()).toEqual([]);

    expect((await call(update, "test-webhook-secret-0123456789")).status).toBe(200);
    expect((await call(update, "test-webhook-secret-0123456789")).status).toBe(200);
    expect(telegram.sent()).toHaveLength(1);
  });
});
