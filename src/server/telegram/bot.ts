import "server-only";

import { createHash } from "node:crypto";

import { createTranslator } from "use-intl/core";
import { z } from "zod";

import { AppError, isAppError } from "@/lib/errors/app-error";
import type { Database } from "@/server/db/client";
import type { TelegramConnection } from "@/server/db/schema";
import { getServerEnv } from "@/server/env";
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
import { listMyFamilies, type FamilyDto } from "@/server/services/families.service";
import { acknowledgeReminder, snoozeReminder } from "@/server/services/reminders.service";
import {
  addShoppingItem,
  getShoppingList,
  getShoppingLists,
  purchaseShoppingItem,
} from "@/server/services/shopping.service";
import { changeTask, getTask, snoozeTaskReminders } from "@/server/services/tasks.service";
import { localParts } from "@/lib/calendar";

import messages from "../../../messages/ru.json";

import {
  answerCallback,
  callTelegram,
  editMessage,
  escapeHtml,
  sendMessage,
  type InlineKeyboard,
} from "./client";
import {
  familyScreen,
  menuKeyboard,
  remindersScreen,
  screenForKeyboardText,
  shoppingScreen,
  tasksScreen,
  todayScreen,
  type Screen,
  type ScreenCode,
} from "./screens";
import {
  addFromText,
  backToAnswer,
  convertToTask,
  moveAdded,
  moveChoices,
  removeAdded,
} from "./text-add";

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
          // The user's message an answer replied to («Это задача» reads it).
          reply_to_message: z.object({ text: z.string().optional() }).optional(),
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
  const name = command.startsWith("/") ? (command.split("@")[0]?.toLowerCase() ?? "") : "";
  const argument = rest.join(" ").trim();

  if (name === "/start") {
    await onStart(db, { telegramUserId: from.id, chatId, token: argument });
    return;
  }
  if (name === "/help" || name === "/menu") {
    // Also (re)installs the keyboard under the text field.
    await sendMessage(chatId, t("help").replace("Family Hub", bold("Family Hub")), undefined, {
      replyKeyboard: menuKeyboard(),
    });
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
  if (!context) {
    await sendMessage(chatId, t("noFamily"));
    return;
  }
  const userId = connection.userId;

  // Keyboard buttons and the old commands open the same screens.
  const screen =
    screenForKeyboardText(text) ??
    (
      {
        "/today": "t",
        "/shopping": "s",
        "/tasks": "k",
        "/reminders": "r",
        "/family": "f",
      } as Record<string, ScreenCode>
    )[name] ??
    null;
  if (screen) {
    const { text: body, keyboard } = await renderScreen(db, userId, context, screen);
    await sendMessage(chatId, body, keyboard);
    return;
  }
  if (name && name !== "/add") {
    await sendMessage(chatId, t("unknown"));
    return;
  }

  // Anything else is a shopping entry: «молоко 2 л, хлеб» (also «/add …»).
  const entry = name === "/add" ? argument : text;
  if (!entry) {
    await sendMessage(
      chatId,
      message.text === undefined ? t("ui.textOnly") : t("ui.notUnderstood"),
    );
    return;
  }
  const result = await addFromText(
    db,
    userId,
    context.active,
    entry,
    `tg-text-${update.update_id}`,
  );
  await sendMessage(chatId, result.text, result.keyboard.length > 0 ? result.keyboard : undefined, {
    replyTo: message.message_id,
  });
}

type FamilyContext = { families: FamilyDto[]; active: FamilyDto };

async function renderScreen(
  db: Database,
  userId: string,
  context: FamilyContext,
  screen: ScreenCode,
  listId: string | null = null,
): Promise<Screen> {
  switch (screen) {
    case "t":
      return todayScreen(db, userId, context.active, context.families.length);
    case "s":
      return shoppingScreen(db, userId, context.active, listId);
    case "k":
      return tasksScreen(db, userId, context.active, "mine");
    case "ka":
      return tasksScreen(db, userId, context.active, "all");
    case "r":
      return remindersScreen(db, userId, context.active);
    case "f":
      return familyScreen(context.families, context.active);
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
      await sendMessage(input.chatId, t("startLinked"), undefined, {
        replyKeyboard: menuKeyboard(),
      });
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

  if (result.reply === "linked") {
    await sendMessage(
      input.chatId,
      t("linked", { name: escapeHtml(result.name || "") }),
      undefined,
      {
        replyKeyboard: menuKeyboard(),
      },
    );
    return;
  }
  await sendMessage(input.chatId, t(result.reply));
}

// ---------------------------------------------------------------- family

async function familyContext(
  db: Database,
  connection: TelegramConnection,
): Promise<FamilyContext | null> {
  const families = await listMyFamilies(db, connection.userId);
  if (families.length === 0) return null;
  const active = families.find((f) => f.id === connection.activeFamilyId) ?? families[0];
  return active ? { families, active } : null;
}

// ---------------------------------------------------------------- callbacks

async function onCallback(db: Database, callback: Callback) {
  const data = callback.data ?? "";
  const separator = data.indexOf(":");
  const action = separator === -1 ? data : data.slice(0, separator);
  const id = separator === -1 ? "" : data.slice(separator + 1);
  // A status button left after an action («✓ Сделано»): nothing to do.
  if (action === "noop") {
    await answerCallback(callback.id);
    return;
  }
  const connection = await findConnectionByTelegramUser(db, callback.from.id);
  if (!connection) {
    await answerCallback(callback.id, t("notLinked"));
    return;
  }
  // Every action but the screen and text-answer ones carries a record ID.
  const withoutId = action === "sc" || action === "mv" || action === "mb" || action === "tk";
  if (!withoutId && !z.uuid().safeParse(id).success) {
    await answerCallback(callback.id, t("gone"));
    return;
  }
  const userId = connection.userId;
  // The callback query ID is unique per press: a retried press is idempotent.
  const key = `tg-${action}-${callback.id}`;
  const message = callback.message;
  const keyboard = message?.reply_markup?.inline_keyboard as InlineKeyboard | undefined;

  try {
    // Screens (screens.ts): redraw the pressed message in place.
    if (SCREEN_ACTIONS.has(action)) {
      const context = await familyContext(db, connection);
      if (!context) {
        await answerCallback(callback.id, t("noFamily"));
        return;
      }
      const result = await onScreenAction(db, connection, context, action, id, key);
      await answerCallback(callback.id, result.answer);
      if (message) {
        await editMessage(
          message.chat.id,
          message.message_id,
          result.screen.text,
          result.screen.keyboard,
        );
      }
      return;
    }

    switch (action) {
      // Answers to plain text (text-add.ts).
      case "rm": {
        const result = await removeAdded(db, userId, id, keyboard);
        await answerCallback(callback.id, result.answer);
        if (message) {
          if (result.text) {
            await editMessage(message.chat.id, message.message_id, result.text, []);
          } else {
            await replaceButtons(message, result.keyboard);
          }
        }
        return;
      }
      case "mv":
      case "mb":
      case "mt":
      case "tk": {
        const context = await familyContext(db, connection);
        if (!context || !message) {
          await answerCallback(callback.id, t("gone"));
          return;
        }
        if (action === "mv") {
          const choices = await moveChoices(db, userId, context.active, keyboard);
          await answerCallback(callback.id, choices ? t("ui.moveChoose") : t("gone"));
          if (choices) await replaceButtons(message, choices);
          return;
        }
        if (action === "mb") {
          await answerCallback(callback.id);
          await replaceButtons(message, backToAnswer(keyboard));
          return;
        }
        if (action === "mt") {
          const result = await moveAdded(db, userId, id, keyboard, key);
          await answerCallback(callback.id, result ? undefined : t("gone"));
          if (result) {
            await editMessage(message.chat.id, message.message_id, result.text, result.keyboard);
          }
          return;
        }
        const original = message.reply_to_message?.text?.trim();
        if (!original) {
          await answerCallback(callback.id, t("gone"));
          return;
        }
        const task = await convertToTask(db, userId, context.active, original, keyboard, key);
        await answerCallback(callback.id);
        await editMessage(message.chat.id, message.message_id, task.text, [
          [{ text: t("ui.openTask"), url: appLink(`/tasks/${task.taskId}`) }],
        ]);
        return;
      }
      // Earlier list messages and the morning summary.
      case "buy": {
        const { item } = await purchaseShoppingItem(db, userId, id, key);
        await answerCallback(callback.id, t("bought", { name: item.name }));
        await removeButton(callback, data);
        return;
      }
      case "done": {
        const task = await completeTask(db, userId, id);
        await answerCallback(callback.id, t("taskCompleted", { title: task.title }));
        await removeButton(callback, data);
        return;
      }
      // Buttons of a notification (Phase 12C): the whole keyboard is replaced
      // by the outcome, so the message shows what was done.
      case "ndone": {
        const task = await completeTask(db, userId, id);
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
      // «Показать список с ✓» under new-items messages: the list screen.
      case "list": {
        await answerCallback(callback.id);
        const context = await familyContext(db, connection);
        if (message && context) {
          // The list may belong to another of the user's families.
          await getShoppingList(db, userId, id);
          let family = context.active;
          for (const candidate of context.families) {
            const lists = await getShoppingLists(db, userId, candidate.id, "ACTIVE");
            if (lists.some((list) => list.id === id)) {
              family = candidate;
              break;
            }
          }
          const screen = await shoppingScreen(db, userId, family, id);
          await sendMessage(message.chat.id, screen.text, screen.keyboard);
        }
        return;
      }
      // A list choice under an answer of the old «/add» flow.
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
        if (message) {
          await sendMessage(
            message.chat.id,
            t("added", { list: escapeHtml(list.list.title), name: escapeHtml(item.name) }),
          );
        }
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

const SCREEN_ACTIONS = new Set(["sc", "sl", "sb", "kd", "ka", "td", "fs"]);

async function onScreenAction(
  db: Database,
  connection: TelegramConnection,
  context: FamilyContext,
  action: string,
  id: string,
  key: string,
): Promise<{ answer?: string; screen: Screen }> {
  const userId = connection.userId;
  switch (action) {
    case "sc": {
      const code = (["t", "s", "k", "ka", "r", "f"] as const).find((c) => c === id) ?? "t";
      return { screen: await renderScreen(db, userId, context, code) };
    }
    case "sl":
      return { screen: await shoppingScreen(db, userId, context.active, id) };
    case "sb": {
      const { item } = await purchaseShoppingItem(db, userId, id, key);
      return {
        answer: t("bought", { name: item.name }),
        screen: await shoppingScreen(db, userId, context.active, item.listId),
      };
    }
    case "kd":
    case "ka":
    case "td": {
      const task = await completeTask(db, userId, id);
      const screen =
        action === "td"
          ? await todayScreen(db, userId, context.active, context.families.length)
          : await tasksScreen(db, userId, context.active, action === "kd" ? "mine" : "all");
      return { answer: t("taskCompleted", { title: task.title }), screen };
    }
    default: {
      // fs: switch the family the bot works with.
      const family = context.families.find((f) => f.id === id);
      if (!family) throw new AppError("NOT_FOUND", "Family not found");
      await updateConnection(db, connection.id, { activeFamilyId: family.id });
      return {
        answer: t("familySwitched", { name: family.name }),
        screen: await todayScreen(db, userId, family, context.families.length),
      };
    }
  }
}

// Completes a task unless it is already done; returns it.
async function completeTask(db: Database, userId: string, taskId: string) {
  const task = await getTask(db, userId, taskId);
  if (task.status !== "COMPLETED") {
    await changeTask(db, userId, taskId, { version: task.version, status: "COMPLETED" });
  }
  return task;
}

function appLink(path: string): string {
  return new URL(path, getServerEnv().NEXT_PUBLIC_APP_URL).toString();
}

async function replaceButtons(message: NonNullable<Callback["message"]>, keyboard: InlineKeyboard) {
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
