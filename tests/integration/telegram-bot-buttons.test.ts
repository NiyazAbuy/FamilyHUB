import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTelegramLink } from "@/server/services/channels.service";
import { createFamily } from "@/server/services/families.service";
import {
  addShoppingItem,
  createShoppingList,
  getShoppingList,
  getShoppingLists,
} from "@/server/services/shopping.service";
import { createTask, getTask, getTasks } from "@/server/services/tasks.service";
import { handleTelegramUpdate } from "@/server/telegram/bot";
import { localParts } from "@/lib/calendar";

import { blockChannels, fakeTelegram, type TelegramCall } from "./fake-channels";
import { createTestUser, setupTestDatabase } from "./setup-db";

// The bot's buttons and plain-text shopping (docs/DESIGN.md §7, «Telegram»).

const { db } = setupTestDatabase();

let telegram: ReturnType<typeof fakeTelegram>;
let updateId = 50_000;

beforeEach(() => {
  telegram = fakeTelegram();
});
afterEach(() => blockChannels());

type Button = { text: string; callback_data?: string; url?: string };
type Keyboard = Button[][];

const message = (from: number, text: string) => ({
  update_id: (updateId += 1),
  message: {
    message_id: 77,
    from: { id: from, first_name: "Т" },
    chat: { id: from, type: "private" },
    text,
  },
});

// A press on a button of a bot message that has `keyboard` and, for answers
// to plain text, replies to the user's message `replyTo`.
const press = (
  from: number,
  data: string,
  options: { keyboard?: Keyboard; replyTo?: string; id?: string } = {},
) => ({
  update_id: (updateId += 1),
  callback_query: {
    id: options.id ?? `cb-${updateId}`,
    from: { id: from },
    data,
    message: {
      message_id: 9,
      chat: { id: from, type: "private" },
      reply_markup: { inline_keyboard: options.keyboard ?? [[{ text: "x", callback_data: data }]] },
      ...(options.replyTo ? { reply_to_message: { text: options.replyTo } } : {}),
    },
  },
});

const lastSent = () => telegram.sent().at(-1) as TelegramCall;
const keyboardOf = (call: TelegramCall | undefined) =>
  ((call?.body.reply_markup as { inline_keyboard?: Keyboard } | undefined)?.inline_keyboard ??
    []) as Keyboard;
const buttons = (keyboard: Keyboard) => keyboard.flat();
const edits = () => telegram.calls.filter((call) => call.method === "editMessageText");

async function linkedFamily(telegramId: number) {
  const anna = await createTestUser(db, `anna${telegramId}`);
  const family = await createFamily(db, anna.id, {
    name: "Семья",
    timezone: "Europe/Moscow",
    defaultCurrency: "RUB",
  });
  const { url } = await createTelegramLink(db, anna.id);
  const token = new URL(url).searchParams.get("start") ?? "";
  await handleTelegramUpdate(db, message(telegramId, `/start ${token}`));
  return { anna, family };
}

async function activeNames(userId: string, listId: string) {
  const { items } = await getShoppingList(db, userId, listId);
  return items.filter((item) => item.status === "ACTIVE").map((item) => item.name);
}

describe("keyboard and screens", () => {
  it("installs the section keyboard when the account is linked and on /menu", async () => {
    await linkedFamily(6001);
    const linked = lastSent().body.reply_markup as {
      keyboard: { text: string }[][];
      is_persistent: boolean;
    };
    expect(linked.keyboard.flat().map((b) => b.text)).toEqual([
      "Сегодня",
      "Покупки",
      "Задачи",
      "Напоминания",
    ]);
    expect(linked.is_persistent).toBe(true);

    await handleTelegramUpdate(db, message(6001, "/menu"));
    expect(lastSent().body.reply_markup).toMatchObject({ is_persistent: true });
  });

  it("opens screens from the keyboard and redraws them in place", async () => {
    const { anna, family } = await linkedFamily(6002);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    const { item } = await addShoppingItem(
      db,
      anna.id,
      list.id,
      { name: "Молоко", quantity: "2", unit: "l", note: null },
      null,
    );

    await handleTelegramUpdate(db, message(6002, "Покупки"));
    expect(lastSent().body.text).toContain("Продукты");
    expect(buttons(keyboardOf(lastSent()))).toContainEqual({
      text: "☐ Молоко — 2 л",
      callback_data: `sb:${item.id}`,
    });

    // Bought from the screen: the same message is redrawn without the item.
    await handleTelegramUpdate(db, press(6002, `sb:${item.id}`));
    expect(await activeNames(anna.id, list.id)).toEqual([]);
    expect(telegram.answers().at(-1)).toBe("Куплено: Молоко");
    expect(edits().at(-1)?.body.text).toContain("Всё куплено");

    // Another screen from a button of this one.
    await handleTelegramUpdate(db, press(6002, "sc:t"));
    expect(edits().at(-1)?.body.text).toContain("Сегодня");
    expect(telegram.sent().length).toBe(2); // the link answer and the shopping screen
  });

  it("completes a task from the tasks screen and redraws it", async () => {
    const { anna, family } = await linkedFamily(6003);
    const { id } = await createTask(
      db,
      anna.id,
      family.id,
      {
        title: "Вынести мусор",
        visibility: "FAMILY",
        priority: "MEDIUM",
        assigneeIds: [anna.id],
        remind: true,
      },
      null,
    );
    await handleTelegramUpdate(db, message(6003, "Задачи"));
    expect(buttons(keyboardOf(lastSent())).map((b) => b.callback_data)).toContain(`kd:${id}`);

    await handleTelegramUpdate(db, press(6003, `kd:${id}`));
    expect((await getTask(db, anna.id, id)).status).toBe("COMPLETED");
    expect(edits().at(-1)?.body.text).toContain("Открытых задач нет");
  });
});

describe("plain text is a shopping entry", () => {
  it("adds several items, skips ones already on the list, and replies to the message", async () => {
    const { anna, family } = await linkedFamily(6101);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    await addShoppingItem(db, anna.id, list.id, { name: "Хлеб", quantity: "1", note: null }, null);

    const update = message(6101, "молоко 2 л, хлеб, яйца 10");
    await handleTelegramUpdate(db, update);
    // A redelivered update adds nothing twice.
    await handleTelegramUpdate(db, update);

    expect((await activeNames(anna.id, list.id)).sort()).toEqual(["Хлеб", "молоко", "яйца"]);
    const answer = lastSent();
    expect(answer.body.text).toContain("Добавлено в «Продукты»: молоко — 2 л, яйца — 10");
    expect(answer.body.text).toContain("Уже в списке: хлеб");
    expect(answer.body.reply_parameters).toMatchObject({ message_id: 77 });
    const data = buttons(keyboardOf(answer)).map((b) => b.callback_data);
    expect(data.filter((d) => d?.startsWith("rm:"))).toHaveLength(2);
    expect(data).toContain("tk");
    expect(data).not.toContain("mv"); // one list only
  });

  it("creates the list «Покупки» when the family has none", async () => {
    const { anna, family } = await linkedFamily(6102);
    await handleTelegramUpdate(db, message(6102, "хлеб"));
    const lists = await getShoppingLists(db, anna.id, family.id, "ACTIVE");
    expect(lists.map((list) => list.title)).toEqual(["Покупки"]);
    expect(await activeNames(anna.id, lists[0]?.id ?? "")).toEqual(["хлеб"]);
  });

  it("removes an added item with its «✕» button", async () => {
    const { anna, family } = await linkedFamily(6103);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    await handleTelegramUpdate(db, message(6103, "молоко, хлеб"));
    const keyboard = keyboardOf(lastSent());
    const milk = buttons(keyboard).find((b) => b.text === "✕ молоко");

    await handleTelegramUpdate(db, press(6103, milk?.callback_data ?? "", { keyboard }));
    expect(await activeNames(anna.id, list.id)).toEqual(["хлеб"]);
    expect(telegram.answers().at(-1)).toBe("Убрано: молоко");
    const markup = telegram.calls.filter((c) => c.method === "editMessageReplyMarkup").at(-1);
    expect(JSON.stringify(markup?.body)).not.toContain(milk?.callback_data);
  });

  it("moves the added items to another list", async () => {
    const { anna, family } = await linkedFamily(6104);
    const dacha = await createShoppingList(db, anna.id, family.id, { title: "Дача" });
    const food = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    await handleTelegramUpdate(db, message(6104, "семена, перчатки"));
    // Added to the most recently changed list.
    expect((await activeNames(anna.id, food.id)).sort()).toEqual(["перчатки", "семена"]);
    const keyboard = keyboardOf(lastSent());
    expect(buttons(keyboard).map((b) => b.callback_data)).toContain("mv");

    await handleTelegramUpdate(db, press(6104, "mv", { keyboard }));
    const choices = telegram.calls.filter((c) => c.method === "editMessageReplyMarkup").at(-1);
    expect(JSON.stringify(choices?.body)).toContain(`mt:${dacha.id}`);

    await handleTelegramUpdate(db, press(6104, `mt:${dacha.id}`, { keyboard }));
    expect(await activeNames(anna.id, food.id)).toEqual([]);
    expect((await activeNames(anna.id, dacha.id)).sort()).toEqual(["перчатки", "семена"]);
    expect(edits().at(-1)?.body.text).toContain("Перенесено в «Дача»");
  });

  it("turns the message into a task with the date from the phrase", async () => {
    const { anna, family } = await linkedFamily(6105);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Продукты" });
    await handleTelegramUpdate(db, message(6105, "оплатить свет завтра"));
    const keyboard = keyboardOf(lastSent());

    await handleTelegramUpdate(
      db,
      press(6105, "tk", { keyboard, replyTo: "оплатить свет завтра" }),
    );
    expect(await activeNames(anna.id, list.id)).toEqual([]);
    const { tasks } = await getTasks(db, anna.id, family.id, { view: "mine", status: "open" });
    const tomorrow = localParts(new Date(Date.now() + 86_400_000), "Europe/Moscow").date;
    expect(tasks.map((task) => [task.title, task.dueDate])).toEqual([["Оплатить свет", tomorrow]]);
    expect(edits().at(-1)?.body.text).toContain("Задача создана: «Оплатить свет»");
  });
});

describe("access", () => {
  it("does not act on another family's records from any button", async () => {
    const { anna, family } = await linkedFamily(6201);
    const list = await createShoppingList(db, anna.id, family.id, { title: "Чужой" });
    const { item } = await addShoppingItem(
      db,
      anna.id,
      list.id,
      { name: "Сыр", quantity: "1", note: null },
      null,
    );
    const { id: taskId } = await createTask(
      db,
      anna.id,
      family.id,
      { title: "Чужая", visibility: "FAMILY", priority: "MEDIUM", assigneeIds: [], remind: true },
      null,
    );

    await linkedFamily(6202); // mallory, with a family of her own
    const foreign = [[{ text: "✕ Сыр", callback_data: `rm:${item.id}` }]];
    for (const update of [
      press(6202, `sb:${item.id}`),
      press(6202, `rm:${item.id}`, { keyboard: foreign }),
      press(6202, `mt:${list.id}`, { keyboard: foreign }),
      press(6202, `kd:${taskId}`),
      press(6202, `td:${taskId}`),
      press(6202, "tk", { keyboard: foreign, replyTo: "чужое" }),
    ]) {
      await handleTelegramUpdate(db, update);
    }

    expect(await activeNames(anna.id, list.id)).toEqual(["Сыр"]);
    expect((await getTask(db, anna.id, taskId)).status).not.toBe("COMPLETED");
    expect(telegram.answers().filter((a) => a.includes("недоступно")).length).toBeGreaterThan(0);
  });
});
