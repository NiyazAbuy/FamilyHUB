import "server-only";

import { createHash } from "node:crypto";

import { createTranslator } from "use-intl/core";
import { z } from "zod";

import { isAppError } from "@/lib/errors/app-error";
import type { Database } from "@/server/db/client";
import type { TelegramConnection } from "@/server/db/schema";
import { getLogger } from "@/server/logger";
import {
  claimTelegramUpdate,
  findConnectionByTelegramUser,
  lockLinkToken,
  markLinkTokenUsed,
  releaseTelegramUpdate,
  updateConnection,
  upsertConnection,
} from "@/server/repositories/channels.repository";
import { findUserById } from "@/server/repositories/users.repository";
import { getTodayEvents } from "@/server/services/events.service";
import { listMyFamilies, type FamilyDto } from "@/server/services/families.service";
import {
  acknowledgeReminder,
  getReminders,
  snoozeReminder,
} from "@/server/services/reminders.service";
import {
  addShoppingItem,
  getShoppingList,
  getShoppingLists,
  purchaseShoppingItem,
} from "@/server/services/shopping.service";
import {
  changeTask,
  getTask,
  getTasks,
  snoozeTaskReminders,
} from "@/server/services/tasks.service";
import { localParts } from "@/lib/calendar";

import messages from "../../../messages/ru.json";

import {
  answerCallback,
  callTelegram,
  escapeHtml,
  sendMessage,
  type InlineKeyboard,
} from "./client";

const t = createTranslator({ locale: "ru", messages, namespace: "Bot" });
// Messages are plain text; headings are made bold here (parse_mode=HTML).
const bold = (text: string) => `<b>${text}</b>`;

// Only the fields the bot uses; unknown update kinds are ignored.
const userSchema = z.object({
  id: z.number().int(),
  first_name: z.string().optional(),
});
const chatSchema = z.object({ id: z.number().int(), type: z.string() });
export const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      message_id: z.number(),
      from: userSchema.optional(),
      chat: chatSchema,
      text: z.string().optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: userSchema,
      data: z.string().optional(),
      message: z
        .object({
          message_id: z.number(),
          chat: chatSchema,
          reply_markup: z.object({ inline_keyboard: z.array(z.array(z.any())) }).optional(),
        })
        .optional(),
    })
    .optional(),
  my_chat_member: z
    .object({
      chat: chatSchema,
      from: userSchema,
      new_chat_member: z.object({ status: z.string() }),
    })
    .optional(),
});
export type TelegramUpdate = z.infer<typeof updateSchema>;

const MAX_ITEMS_PER_LIST = 20;
const MAX_LISTS = 3;

export function hashLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// ---------------------------------------------------------------- entry point

// Handles one update exactly once: the update ID is recorded first and
// released again if handling fails, so Telegram's redelivery can retry it.
export async function handleTelegramUpdate(db: Database, raw: unknown): Promise<void> {
  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) return;
  const update = parsed.data;
  if (!(await claimTelegramUpdate(db, update.update_id))) return;
  try {
    if (update.message) await onMessage(db, update, update.message);
    else if (update.callback_query) await onCallback(db, update.callback_query);
    else if (update.my_chat_member) await onMembership(db, update.my_chat_member);
  } catch (error) {
    await releaseTelegramUpdate(db, update.update_id);
    throw error;
  }
}

type Message = NonNullable<TelegramUpdate["message"]>;
type Callback = NonNullable<TelegramUpdate["callback_query"]>;

async function onMembership(db: Database, change: NonNullable<TelegramUpdate["my_chat_member"]>) {
  if (change.chat.type !== "private") return;
  const connection = await findConnectionByTelegramUser(db, change.from.id);
  if (!connection) return;
  const status = change.new_chat_member.status;
  if (status === "kicked") await updateConnection(db, connection.id, { blockedAt: new Date() });
  if (status === "member") await updateConnection(db, connection.id, { blockedAt: null });
}

async function onMessage(db: Database, update: TelegramUpdate, message: Message) {
  const chatId = message.chat.id;
  if (message.chat.type !== "private") {
    await sendMessage(chatId, t("privateOnly"));
    return;
  }
  const from = message.from;
  const text = message.text?.trim() ?? "";
  if (!from) return;
  const [command = "", ...rest] = text.split(/\s+/);
  const name = command.split("@")[0]?.toLowerCase() ?? "";
  const argument = rest.join(" ").trim();

  if (name === "/start") {
    await onStart(db, { telegramUserId: from.id, chatId, token: argument });
    return;
  }
  if (name === "/help") {
    await sendMessage(chatId, t("help").replace("Family Hub", bold("Family Hub")));
    return;
  }

  const connection = await findConnectionByTelegramUser(db, from.id);
  if (!connection) {
    await sendMessage(chatId, t("notLinked"));
    return;
  }
  // A message from the user means the chat is usable again.
  if (connection.blockedAt || connection.chatId !== chatId) {
    await upsertConnection(db, {
      userId: connection.userId,
      telegramUserId: from.id,
      chatId,
      now: new Date(),
    });
  }
  const context = await familyContext(db, connection);
  if (!context && name !== "/family") {
    await sendMessage(chatId, t("noFamily"));
    return;
  }

  switch (name) {
    case "/shopping":
      return showShopping(db, chatId, connection.userId, context?.active ?? null);
    case "/tasks":
      return showTasks(db, chatId, connection.userId, context?.active ?? null);
    case "/today":
      return showToday(db, chatId, connection.userId, context?.active ?? null);
    case "/reminders":
      return showReminders(db, chatId, connection.userId, context?.active ?? null);
    case "/family":
      return chooseFamily(chatId, context?.families ?? []);
    case "/add":
      return addItem(
        db,
        chatId,
        connection,
        context?.active ?? null,
        argument,
        `tg-add-${update.update_id}`,
      );
    default:
      await sendMessage(chatId, t("unknown"));
  }
}

// ---------------------------------------------------------------- linking

async function onStart(
  db: Database,
  input: { telegramUserId: number; chatId: number; token: string },
) {
  if (!input.token) {
    const connection = await findConnectionByTelegramUser(db, input.telegramUserId);
    if (connection) {
      await upsertConnection(db, {
        userId: connection.userId,
        telegramUserId: input.telegramUserId,
        chatId: input.chatId,
        now: new Date(),
      });
      await sendMessage(input.chatId, t("startLinked"));
    } else {
      await sendMessage(input.chatId, t("startNotLinked"));
    }
    return;
  }

  const result = await db.transaction(async (tx) => {
    const now = new Date();
    const token = /^[A-Za-z0-9_-]{16,64}$/.test(input.token)
      ? await lockLinkToken(tx, hashLinkToken(input.token), now)
      : null;
    if (!token) return { reply: "linkInvalid" as const };
    const user = await findUserById(tx, token.userId);
    if (!user) return { reply: "linkInvalid" as const };
    // A user who signed in with Telegram can link only that Telegram account,
    // so a forwarded link cannot attach someone else's chat.
    if (user.telegramUserId !== null && user.telegramUserId !== input.telegramUserId) {
      return { reply: "linkWrongAccount" as const };
    }
    const existing = await findConnectionByTelegramUser(tx, input.telegramUserId);
    if (existing && existing.userId !== user.id) return { reply: "linkTaken" as const };
    await upsertConnection(tx, {
      userId: user.id,
      telegramUserId: input.telegramUserId,
      chatId: input.chatId,
      now,
    });
    await markLinkTokenUsed(tx, token.id, now);
    return {
      reply: "linked" as const,
      name: [user.firstName, user.lastName].filter(Boolean).join(" "),
    };
  });

  await sendMessage(
    input.chatId,
    result.reply === "linked"
      ? t("linked", { name: escapeHtml(result.name || "") })
      : t(result.reply),
  );
}

// ---------------------------------------------------------------- family

async function familyContext(db: Database, connection: TelegramConnection) {
  const families = await listMyFamilies(db, connection.userId);
  if (families.length === 0) return null;
  const active = families.find((f) => f.id === connection.activeFamilyId) ?? families[0];
  return active ? { families, active } : null;
}

async function chooseFamily(chatId: number, families: FamilyDto[]) {
  if (families.length === 0) {
    await sendMessage(chatId, t("noFamily"));
    return;
  }
  await sendMessage(
    chatId,
    t("familyChoose"),
    families.map((family) => [{ text: family.name, callback_data: `fam:${family.id}` }]),
  );
}

// ---------------------------------------------------------------- commands

async function showShopping(
  db: Database,
  chatId: number,
  userId: string,
  family: FamilyDto | null,
) {
  if (!family) return;
  const lists = await getShoppingLists(db, userId, family.id, "ACTIVE");
  if (lists.length === 0) {
    await sendMessage(chatId, t("shoppingNoLists"));
    return;
  }
  for (const summary of lists.slice(0, MAX_LISTS)) {
    await sendList(db, chatId, userId, summary.id);
  }
}

// One list with a «✓» button per item to buy.
async function sendList(db: Database, chatId: number, userId: string, listId: string) {
  const { list: summary, items } = await getShoppingList(db, userId, listId);
  const active = items.filter((item) => item.status === "ACTIVE");
  if (active.length === 0) {
    await sendMessage(chatId, `${bold(escapeHtml(summary.title))}\n${t("shoppingEmpty")}`);
    return;
  }
  const shown = active.slice(0, MAX_ITEMS_PER_LIST);
  const keyboard: InlineKeyboard = shown.map((item) => [
    {
      text: `✓ ${item.name}${item.quantity !== "1" || item.unit ? ` — ${item.quantity.replace(".", ",")}` : ""}`.slice(
        0,
        60,
      ),
      callback_data: `buy:${item.id}`,
    },
  ]);
  const more = active.length - shown.length;
  await sendMessage(
    chatId,
    [bold(escapeHtml(summary.title)), more > 0 ? t("shoppingMore", { count: more }) : ""]
      .filter(Boolean)
      .join("\n"),
    keyboard,
  );
}

async function showTasks(db: Database, chatId: number, userId: string, family: FamilyDto | null) {
  if (!family) return;
  const { tasks } = await getTasks(db, userId, family.id, { view: "mine", status: "open" });
  if (tasks.length === 0) {
    await sendMessage(chatId, t("tasksEmpty"));
    return;
  }
  const shown = tasks.slice(0, 20);
  const lines = shown.map((task) => {
    const due = task.dueDate
      ? ` — ${formatDay(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ""}${task.due === "OVERDUE" ? ` (${t("overdue")})` : ""}`
      : "";
    return `• ${escapeHtml(task.title)}${due}`;
  });
  await sendMessage(
    chatId,
    [bold(t("tasksTitle")), ...lines].join("\n"),
    shown.map((task) => [
      { text: `✓ ${task.title}`.slice(0, 60), callback_data: `done:${task.id}` },
    ]),
  );
}

async function showToday(db: Database, chatId: number, userId: string, family: FamilyDto | null) {
  if (!family) return;
  const [{ today, occurrences }, { tasks }] = await Promise.all([
    getTodayEvents(db, userId, family.id),
    getTasks(db, userId, family.id, { view: "mine", status: "open" }),
  ]);
  const due = tasks.filter((task) => task.due === "TODAY" || task.due === "OVERDUE");
  if (occurrences.length === 0 && due.length === 0) {
    await sendMessage(chatId, t("todayEmpty"));
    return;
  }
  const lines = [bold(t("todayTitle", { date: formatDay(today) }))];
  if (occurrences.length > 0) {
    lines.push("", bold(t("todayEvents")));
    for (const event of occurrences) {
      lines.push(
        `• ${event.allDay ? t("allDay") : (event.startTime ?? "")} ${escapeHtml(event.title)}`,
      );
    }
  }
  if (due.length > 0) {
    lines.push("", bold(t("todayTasks")));
    for (const task of due) {
      const suffix =
        task.due === "OVERDUE" ? ` (${t("overdue")})` : task.dueTime ? ` ${task.dueTime}` : "";
      lines.push(`• ${escapeHtml(task.title)}${suffix}`);
    }
  }
  await sendMessage(chatId, lines.join("\n"));
}

async function showReminders(
  db: Database,
  chatId: number,
  userId: string,
  family: FamilyDto | null,
) {
  if (!family) return;
  const reminders = (await getReminders(db, userId, family.id)).filter(
    (r) => r.status === "ACTIVE",
  );
  if (reminders.length === 0) {
    await sendMessage(chatId, t("remindersEmpty"));
    return;
  }
  await sendMessage(
    chatId,
    [
      bold(t("remindersTitle")),
      ...reminders
        .slice(0, 20)
        .map((r) => `• ${formatDay(r.date)} ${r.time} — ${escapeHtml(r.title)}`),
    ].join("\n"),
  );
}

async function addItem(
  db: Database,
  chatId: number,
  connection: TelegramConnection,
  family: FamilyDto | null,
  text: string,
  key: string,
) {
  if (!family) return;
  const name = text.slice(0, 200);
  if (!name) {
    await sendMessage(chatId, t("addUsage"));
    return;
  }
  const lists = await getShoppingLists(db, connection.userId, family.id, "ACTIVE");
  if (lists.length === 0) {
    await sendMessage(chatId, t("shoppingNoLists"));
    return;
  }
  if (lists.length === 1 && lists[0]) {
    await addShoppingItem(
      db,
      connection.userId,
      lists[0].id,
      { name, quantity: "1", note: null },
      key,
    );
    await sendMessage(
      chatId,
      t("added", { list: escapeHtml(lists[0].title), name: escapeHtml(name) }),
    );
    return;
  }
  await updateConnection(db, connection.id, { pendingAddText: name });
  await sendMessage(
    chatId,
    t("addChoose", { name: escapeHtml(name) }),
    lists
      .slice(0, 10)
      .map((list) => [{ text: list.title.slice(0, 60), callback_data: `addto:${list.id}` }]),
  );
}

// ---------------------------------------------------------------- callbacks

async function onCallback(db: Database, callback: Callback) {
  const data = callback.data ?? "";
  const [action = "", id = ""] = data.split(":");
  // A status button left after an action («✓ Сделано»): nothing to do.
  if (action === "noop") {
    await answerCallback(callback.id);
    return;
  }
  const connection = await findConnectionByTelegramUser(db, callback.from.id);
  if (!connection || !z.uuid().safeParse(id).success) {
    await answerCallback(callback.id, connection ? t("gone") : t("notLinked"));
    return;
  }
  const userId = connection.userId;
  // The callback query ID is unique per press: a retried press is idempotent.
  const key = `tg-${action}-${callback.id}`;

  try {
    switch (action) {
      case "buy": {
        const { item } = await purchaseShoppingItem(db, userId, id, key);
        await answerCallback(callback.id, t("bought", { name: item.name }));
        await removeButton(callback, data);
        return;
      }
      case "done": {
        const task = await getTask(db, userId, id);
        if (task.status !== "COMPLETED") {
          await changeTask(db, userId, id, { version: task.version, status: "COMPLETED" });
        }
        await answerCallback(callback.id, t("taskCompleted", { title: task.title }));
        await removeButton(callback, data);
        return;
      }
      // Buttons of a notification (Phase 12C): the whole keyboard is replaced
      // by the outcome, so the message shows what was done.
      case "ndone": {
        const task = await getTask(db, userId, id);
        if (task.status !== "COMPLETED") {
          await changeTask(db, userId, id, { version: task.version, status: "COMPLETED" });
        }
        await answerCallback(callback.id, t("taskCompleted", { title: task.title }));
        await replaceKeyboard(callback, t("statusDone"));
        return;
      }
      case "snh":
      case "snt": {
        const choice = action === "snh" ? "HOUR" : "TOMORROW";
        const result = await snoozeTaskReminders(db, userId, id, choice, callback.id);
        await answerSnooze(callback, choice, result);
        return;
      }
      case "rdone": {
        const { title } = await acknowledgeReminder(db, userId, id);
        await answerCallback(callback.id, t("reminderDone", { title }));
        await replaceKeyboard(callback, t("statusDone"));
        return;
      }
      case "rsnh":
      case "rsnt": {
        const choice = action === "rsnh" ? "HOUR" : "TOMORROW";
        const result = await snoozeReminder(db, userId, id, choice);
        await answerSnooze(callback, choice, result);
        return;
      }
      case "list": {
        await answerCallback(callback.id);
        if (callback.message) await sendList(db, callback.message.chat.id, userId, id);
        return;
      }
      case "addto": {
        const name = connection.pendingAddText;
        if (!name) {
          await answerCallback(callback.id, t("gone"));
          return;
        }
        const { item } = await addShoppingItem(
          db,
          userId,
          id,
          { name, quantity: "1", note: null },
          key,
        );
        await updateConnection(db, connection.id, { pendingAddText: null });
        const list = await getShoppingList(db, userId, item.listId);
        await answerCallback(callback.id);
        if (callback.message) {
          await sendMessage(
            callback.message.chat.id,
            t("added", { list: escapeHtml(list.list.title), name: escapeHtml(item.name) }),
          );
        }
        return;
      }
      case "fam": {
        const families = await listMyFamilies(db, userId);
        const family = families.find((f) => f.id === id);
        if (!family) {
          await answerCallback(callback.id, t("gone"));
          return;
        }
        await updateConnection(db, connection.id, { activeFamilyId: family.id });
        await answerCallback(callback.id, t("familySwitched", { name: family.name }));
        return;
      }
      default:
        await answerCallback(callback.id, t("gone"));
    }
  } catch (error) {
    // Business errors (item gone, no access, stale version) get a short answer.
    if (isAppError(error)) {
      await answerCallback(callback.id, error.code === "NOT_FOUND" ? t("gone") : t("failed"));
      return;
    }
    throw error;
  }
}

async function answerSnooze(
  callback: Callback,
  choice: "HOUR" | "TOMORROW",
  result: { until: Date; timeZone: string },
) {
  const time = localParts(result.until, result.timeZone).time;
  await answerCallback(
    callback.id,
    choice === "HOUR" ? t("snoozed", { time }) : t("snoozedTomorrow", { time }),
  );
  await replaceKeyboard(
    callback,
    choice === "HOUR" ? t("statusSnoozed", { time }) : t("statusSnoozedTomorrow", { time }),
  );
}

// Replaces the action buttons of a notification with its outcome; link
// buttons («Открыть в Family Hub») stay.
async function replaceKeyboard(callback: Callback, status: string) {
  const message = callback.message;
  if (!message) return;
  const links = ((message.reply_markup?.inline_keyboard ?? []) as InlineKeyboard).filter((row) =>
    row.every((button) => button.url),
  );
  try {
    await callTelegram("editMessageReplyMarkup", {
      chat_id: message.chat.id,
      message_id: message.message_id,
      reply_markup: { inline_keyboard: [[{ text: status, callback_data: "noop" }], ...links] },
    });
  } catch (error) {
    // Cosmetic only; the action itself succeeded.
    getLogger().debug({ err: error }, "could not update the bot keyboard");
  }
}

// Removes the pressed button from the message so the list stays current.
async function removeButton(callback: Callback, data: string) {
  const message = callback.message;
  if (!message?.reply_markup) return;
  const keyboard = (message.reply_markup.inline_keyboard as InlineKeyboard)
    .map((row) => row.filter((button) => button.callback_data !== data))
    .filter((row) => row.length > 0);
  try {
    await callTelegram("editMessageReplyMarkup", {
      chat_id: message.chat.id,
      message_id: message.message_id,
      reply_markup: { inline_keyboard: keyboard },
    });
  } catch (error) {
    // Cosmetic only; the action itself succeeded.
    getLogger().debug({ err: error }, "could not update the bot keyboard");
  }
}

function formatDay(isoDate: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}
