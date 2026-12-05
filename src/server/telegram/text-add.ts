import "server-only";

import { createTranslator } from "use-intl/core";

import { isAppError } from "@/lib/errors/app-error";
import { parsePhrase } from "@/lib/quick-parse";
import { normalizeName, parseShoppingEntries } from "@/lib/shopping";
import { TASK_TITLE_MAX } from "@/lib/tasks";
import type { Database } from "@/server/db/client";
import type { FamilyDto } from "@/server/services/families.service";
import {
  addShoppingItem,
  createItemSchema,
  createShoppingList,
  getShoppingItem,
  getShoppingList,
  getShoppingLists,
  removeShoppingItem,
  type ShoppingItemDto,
} from "@/server/services/shopping.service";
import { createTask, createTaskSchema } from "@/server/services/tasks.service";

import messages from "../../../messages/ru.json";

import { escapeHtml, type InlineButton, type InlineKeyboard } from "./client";
import { familyToday, formatDay, itemLabel } from "./screens";

// Plain text sent to the bot is a shopping entry (docs/DESIGN.md §7,
// «Telegram»): «молоко 2 л, хлеб» is parsed like the app's add field and
// added to the most recently changed list. The answer replies to the user's
// message and carries the added items as «✕» buttons, so its own keyboard is
// the record of what was added (no database state):
//   rm:<itemId>   remove that item again
//   mv            show the other lists      mb  back to the answer
//   mt:<listId>   move the added items there
//   tk            turn the original text (the replied message) into a task

const t = createTranslator({ locale: "ru", messages, namespace: "Bot" });
const tRoot = createTranslator({ locale: "ru", messages });

const MAX_ENTRIES = 20;
const ITEM_NAME_MAX = 200;

type Added = Pick<ShoppingItemDto, "id" | "name" | "quantity" | "unit">;

export type TextAddResult = { text: string; keyboard: InlineKeyboard };

function removeButtons(items: Added[]): InlineKeyboard {
  const rows: InlineKeyboard = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(
      items.slice(i, i + 2).map((item) => ({
        text: t("ui.removeButton", { name: item.name }).slice(0, 60),
        callback_data: `rm:${item.id}`,
      })),
    );
  }
  return rows;
}

function answerKeyboard(itemRows: InlineKeyboard, canMove: boolean): InlineKeyboard {
  return [
    ...itemRows,
    ...(canMove && itemRows.length > 0
      ? [[{ text: t("ui.moveButton"), callback_data: "mv" }]]
      : []),
    [{ text: t("ui.taskButton"), callback_data: "tk" }],
  ];
}

// The «✕» buttons still on an answer: the items it added and not removed.
export function addedItemButtons(keyboard: InlineKeyboard | undefined): InlineButton[] {
  return (keyboard ?? []).flat().filter((b) => b.callback_data?.startsWith("rm:"));
}

function itemRowsFromButtons(buttons: InlineButton[]): InlineKeyboard {
  const rows: InlineKeyboard = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

function idOf(b: InlineButton): string {
  return (b.callback_data ?? "").slice("rm:".length);
}

async function defaultList(db: Database, userId: string, family: FamilyDto) {
  const lists = await getShoppingLists(db, userId, family.id, "ACTIVE");
  const first = lists[0];
  if (first) return { list: { id: first.id, title: first.title }, listCount: lists.length };
  const created = await createShoppingList(db, userId, family.id, {
    title: tRoot("QuickAdd.defaultListTitle"),
  });
  return { list: { id: created.id, title: created.title }, listCount: 1 };
}

// Adds the entries of one message; names already on the list are skipped.
export async function addFromText(
  db: Database,
  userId: string,
  family: FamilyDto,
  text: string,
  keyPrefix: string,
): Promise<TextAddResult> {
  const entries = parseShoppingEntries(text).slice(0, MAX_ENTRIES);
  if (entries.length === 0) return { text: t("ui.notUnderstood"), keyboard: [] };

  const { list, listCount } = await defaultList(db, userId, family);
  const { items } = await getShoppingList(db, userId, list.id);
  const onList = new Set(
    items.filter((item) => item.status === "ACTIVE").map((item) => normalizeName(item.name)),
  );

  const added: Added[] = [];
  const skipped: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const key = normalizeName(entry.name);
    if (onList.has(key)) {
      skipped.push(entry.name);
      continue;
    }
    onList.add(key);
    const input = createItemSchema.parse({
      name: entry.name.slice(0, ITEM_NAME_MAX),
      quantity: entry.quantity ?? "1",
      unit: entry.unit,
    });
    const { item } = await addShoppingItem(db, userId, list.id, input, `${keyPrefix}-${index}`);
    added.push(item);
  }

  const lines = [
    added.length > 0
      ? t("ui.added", {
          list: escapeHtml(list.title),
          items: escapeHtml(added.map(itemLabel).join(", ")),
        })
      : t("ui.nothingAdded", { list: escapeHtml(list.title) }),
  ];
  if (added.length > 0 && skipped.length > 0) {
    lines.push(t("ui.alreadyInList", { items: escapeHtml(skipped.join(", ")) }));
  }
  return {
    text: lines.join("\n"),
    keyboard: answerKeyboard(removeButtons(added), listCount > 1),
  };
}

// «✕ Молоко»: removes the item; the answer keeps the other buttons.
export async function removeAdded(
  db: Database,
  userId: string,
  itemId: string,
  keyboard: InlineKeyboard | undefined,
): Promise<{ answer: string; text: string | null; keyboard: InlineKeyboard }> {
  let name = "";
  let listTitle = "";
  try {
    const item = await getShoppingItem(db, userId, itemId);
    name = item.name;
    listTitle = (await getShoppingList(db, userId, item.listId)).list.title;
    await removeShoppingItem(db, userId, itemId);
  } catch (error) {
    // Already removed (a second press, or in the app): just update the answer.
    if (!isAppError(error) || error.code !== "NOT_FOUND") throw error;
  }
  const remaining = addedItemButtons(keyboard).filter((b) => idOf(b) !== itemId);
  const canMove = (keyboard ?? []).flat().some((b) => b.callback_data === "mv");
  return {
    answer: name ? t("ui.removed", { name }) : t("gone"),
    // Nothing left to undo: the answer becomes a plain outcome.
    text:
      remaining.length === 0 && listTitle
        ? t("ui.allRemoved", { list: escapeHtml(listTitle) })
        : null,
    keyboard: answerKeyboard(itemRowsFromButtons(remaining), canMove),
  };
}

// «В другой список»: the other active lists of the added items' family.
export async function moveChoices(
  db: Database,
  userId: string,
  family: FamilyDto,
  keyboard: InlineKeyboard | undefined,
): Promise<InlineKeyboard | null> {
  const buttons = addedItemButtons(keyboard);
  const first = buttons[0];
  if (!first) return null;
  const source = await getShoppingItem(db, userId, idOf(first));
  const lists = await getShoppingLists(db, userId, family.id, "ACTIVE");
  const targets = lists.filter((list) => list.id !== source.listId);
  if (targets.length === 0) return null;
  return [
    ...itemRowsFromButtons(buttons),
    ...targets
      .slice(0, 8)
      .map((list) => [{ text: `→ ${list.title}`.slice(0, 60), callback_data: `mt:${list.id}` }]),
    [{ text: t("ui.back"), callback_data: "mb" }],
  ];
}

export function backToAnswer(keyboard: InlineKeyboard | undefined): InlineKeyboard {
  return answerKeyboard(itemRowsFromButtons(addedItemButtons(keyboard)), true);
}

// Moves the added items to another list: each is added there (idempotent per
// press) and then removed from its list. A failure in between is retried by
// Telegram's redelivery of the same press, which replays the additions.
export async function moveAdded(
  db: Database,
  userId: string,
  targetListId: string,
  keyboard: InlineKeyboard | undefined,
  keyPrefix: string,
): Promise<TextAddResult | null> {
  const target = await getShoppingList(db, userId, targetListId);
  const moved: Added[] = [];
  for (const [index, b] of addedItemButtons(keyboard).entries()) {
    let item: ShoppingItemDto;
    try {
      item = await getShoppingItem(db, userId, idOf(b));
    } catch (error) {
      if (isAppError(error) && error.code === "NOT_FOUND") continue;
      throw error;
    }
    if (item.listId === targetListId) {
      moved.push(item);
      continue;
    }
    const input = createItemSchema.parse({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      note: item.note,
    });
    const { item: copy } = await addShoppingItem(
      db,
      userId,
      targetListId,
      input,
      `${keyPrefix}-${index}`,
    );
    await removeShoppingItem(db, userId, item.id).catch((error: unknown) => {
      if (!isAppError(error) || error.code !== "NOT_FOUND") throw error;
    });
    moved.push(copy);
  }
  if (moved.length === 0) return null;
  return {
    text: t("ui.moved", {
      list: escapeHtml(target.list.title),
      items: escapeHtml(moved.map(itemLabel).join(", ")),
    }),
    keyboard: answerKeyboard(removeButtons(moved), true),
  };
}

// «Это задача»: the original message becomes a task with the date, time,
// repetition and urgency read from it (like the app's quick add); the items
// it added are removed.
export async function convertToTask(
  db: Database,
  userId: string,
  family: FamilyDto,
  originalText: string,
  keyboard: InlineKeyboard | undefined,
  idempotencyKey: string,
): Promise<{ text: string; taskId: string }> {
  const parsed = parsePhrase(originalText, familyToday(family));
  const title = (parsed.title || originalText).trim().slice(0, TASK_TITLE_MAX);
  const input = createTaskSchema.parse({
    title,
    dueDate: parsed.date,
    dueTime: parsed.date && parsed.time ? parsed.time : null,
    priority: parsed.urgent ? "URGENT" : "MEDIUM",
    assigneeIds: [userId],
    recurrence: parsed.date ? parsed.recurrence : null,
  });
  const { id } = await createTask(db, userId, family.id, input, idempotencyKey);
  for (const b of addedItemButtons(keyboard)) {
    await removeShoppingItem(db, userId, idOf(b)).catch((error: unknown) => {
      if (!isAppError(error) || error.code !== "NOT_FOUND") throw error;
    });
  }
  const lines = [t("ui.taskCreated", { title: escapeHtml(title) })];
  if (parsed.date) {
    lines.push(
      t("ui.taskDue", {
        date: `${formatDay(parsed.date)}${parsed.time ? ` ${parsed.time}` : ""}`,
      }),
    );
  }
  return { text: lines.join("\n"), taskId: id };
}
