import "server-only";

import { createTranslator } from "use-intl/core";

import { localParts } from "@/lib/calendar";
import type { Database } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { getTodayEvents } from "@/server/services/events.service";
import type { FamilyDto } from "@/server/services/families.service";
import { getReminders } from "@/server/services/reminders.service";
import {
  getShoppingList,
  getShoppingLists,
  type ShoppingItemDto,
} from "@/server/services/shopping.service";
import { getTasks, type TaskSummaryDto } from "@/server/services/tasks.service";

import messages from "../../../messages/ru.json";

import { escapeHtml, type InlineKeyboard, type ReplyKeyboard } from "./client";

// The bot's screens (docs/DESIGN.md §7, «Telegram»): each is one message with
// inline buttons, sent anew from the keyboard and edited in place by its own
// buttons, so the chat does not fill up with copies.
//
// Callback data (at most 64 bytes):
//   sc:<t|s|k|ka|r|f>  open a screen (today, shopping, my/all tasks, reminders, family)
//   sl:<listId>        shopping screen of a list
//   sb:<itemId>        mark bought, then redraw the shopping screen
//   kd:/ka:/td:<id>    complete a task, then redraw my tasks / all tasks / today
//   fs:<familyId>      switch the family, then redraw today

const t = createTranslator({ locale: "ru", messages, namespace: "Bot" });
const tRoot = createTranslator({ locale: "ru", messages });
const bold = (text: string) => `<b>${text}</b>`;

const MAX_ITEMS = 20;
const MAX_TASKS = 15;
const MAX_TODAY_BUTTONS = 8;
const BUTTON_TEXT_MAX = 60;

export type Screen = { text: string; keyboard: InlineKeyboard };
export type ScreenCode = "t" | "s" | "k" | "ka" | "r" | "f";

export const KEYBOARD_SCREENS = {
  today: "t",
  shopping: "s",
  tasks: "k",
  reminders: "r",
} as const satisfies Record<string, ScreenCode>;

// The keyboard under the text field: the four sections.
export function menuKeyboard(): ReplyKeyboard {
  return {
    keyboard: [
      [{ text: t("ui.keyboard.today") }, { text: t("ui.keyboard.shopping") }],
      [{ text: t("ui.keyboard.tasks") }, { text: t("ui.keyboard.reminders") }],
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: t("ui.placeholder"),
  };
}

// The screen a keyboard button opens, or null for any other text.
export function screenForKeyboardText(text: string): ScreenCode | null {
  const normalized = text.trim().toLowerCase();
  for (const [key, code] of Object.entries(KEYBOARD_SCREENS)) {
    if (t(`ui.keyboard.${key as keyof typeof KEYBOARD_SCREENS}`).toLowerCase() === normalized) {
      return code;
    }
  }
  return null;
}

function appUrl(path: string): string {
  return new URL(path, getServerEnv().NEXT_PUBLIC_APP_URL).toString();
}

function button(text: string, data: string) {
  return { text: text.slice(0, BUTTON_TEXT_MAX), callback_data: data };
}

function link(text: string, path: string) {
  return { text, url: appUrl(path) };
}

export function formatDay(isoDate: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

// «Молоко — 2 л», «Хлеб» (a single piece needs no quantity).
export function itemLabel(item: Pick<ShoppingItemDto, "name" | "quantity" | "unit">): string {
  const unit = item.unit ? tRoot(`Shopping.units.${item.unit}`) : "";
  const quantity = item.quantity.replace(".", ",");
  if (quantity === "1" && !item.unit) return item.name;
  return `${item.name} — ${quantity}${unit ? ` ${unit}` : ""}`;
}

function taskDue(task: TaskSummaryDto): string {
  if (!task.dueDate) return "";
  const time = task.dueTime ? ` ${task.dueTime}` : "";
  const overdue = task.due === "OVERDUE" ? ` (${t("overdue")})` : "";
  return ` — ${formatDay(task.dueDate)}${time}${overdue}`;
}

// ------------------------------------------------------------------ today

export async function todayScreen(
  db: Database,
  userId: string,
  family: FamilyDto,
  familyCount: number,
): Promise<Screen> {
  const [{ today, occurrences }, { tasks }, reminders, lists] = await Promise.all([
    getTodayEvents(db, userId, family.id),
    getTasks(db, userId, family.id, { view: "mine", status: "open" }),
    getReminders(db, userId, family.id),
    getShoppingLists(db, userId, family.id, "ACTIVE"),
  ]);
  const overdue = tasks.filter((task) => task.due === "OVERDUE");
  const dueToday = tasks.filter((task) => task.due === "TODAY");
  const remindersToday = reminders.filter((r) => r.status === "ACTIVE" && r.date === today);

  const heading = t("todayTitle", { date: formatDay(today) });
  const lines = [bold(familyCount > 1 ? `${heading} · ${escapeHtml(family.name)}` : heading)];
  if (overdue.length > 0) {
    lines.push("", bold(t("ui.todayOverdue")));
    for (const task of overdue) lines.push(`• ${escapeHtml(task.title)}${taskDue(task)}`);
  }
  const todayLines = [
    ...occurrences.map(
      (event) =>
        `• ${event.allDay ? t("allDay") : (event.startTime ?? "")} ${escapeHtml(event.title)}`,
    ),
    ...dueToday.map(
      (task) => `• ${task.dueTime ? `${task.dueTime} ` : ""}${escapeHtml(task.title)}`,
    ),
    ...remindersToday.map((r) => `• ⏰ ${r.time} ${escapeHtml(r.title)}`),
  ];
  if (todayLines.length > 0) lines.push("", bold(t("ui.todayToday")), ...todayLines);
  if (overdue.length === 0 && todayLines.length === 0) lines.push("", t("ui.todayCalm"));

  const keyboard: InlineKeyboard = [...overdue, ...dueToday]
    .slice(0, MAX_TODAY_BUTTONS)
    .map((task) => [button(`✓ ${task.title}`, `td:${task.id}`)]);
  const toBuy = lists.reduce((sum, list) => sum + list.activeCount, 0);
  keyboard.push([
    button(toBuy > 0 ? t("ui.toBuy", { count: toBuy }) : t("ui.toBuyNone"), "sc:s"),
    button(t("ui.refresh"), "sc:t"),
  ]);
  if (familyCount > 1) {
    keyboard.push([button(t("ui.familyButton", { name: family.name }), "sc:f")]);
  }
  return { text: lines.join("\n"), keyboard };
}

// ------------------------------------------------------------------ shopping

export async function shoppingScreen(
  db: Database,
  userId: string,
  family: FamilyDto,
  listId: string | null,
): Promise<Screen> {
  // Most recently changed first, like the app's «Покупки».
  const lists = await getShoppingLists(db, userId, family.id, "ACTIVE");
  const current = lists.find((list) => list.id === listId) ?? lists[0];
  if (!current) {
    return {
      text: t("ui.shoppingNoLists", { title: tRoot("QuickAdd.defaultListTitle") }),
      keyboard: [[button(t("ui.refresh"), "sc:s")]],
    };
  }

  const { items } = await getShoppingList(db, userId, current.id);
  const active = items.filter((item) => item.status === "ACTIVE");
  const shown = active.slice(0, MAX_ITEMS);
  const title = bold(escapeHtml(current.title));
  const lines =
    active.length === 0
      ? [title, t("ui.shoppingAllBought")]
      : [`${title} · ${t("ui.shoppingCount", { count: active.length })}`, t("ui.shoppingHint")];
  if (active.length > shown.length) {
    lines.push(t("ui.shoppingMore", { count: active.length - shown.length }));
  }

  const keyboard: InlineKeyboard = shown.map((item) => [
    button(`☐ ${itemLabel(item)}`, `sb:${item.id}`),
  ]);
  if (lists.length > 1) {
    const index = lists.indexOf(current);
    const previous = lists[(index - 1 + lists.length) % lists.length];
    const next = lists[(index + 1) % lists.length];
    if (previous && next) {
      keyboard.push(
        previous.id === next.id
          ? [button(`${next.title} ›`, `sl:${next.id}`)]
          : [
              button(`‹ ${previous.title}`, `sl:${previous.id}`),
              button(`${next.title} ›`, `sl:${next.id}`),
            ],
      );
    }
  }
  keyboard.push([
    button(t("ui.refresh"), `sl:${current.id}`),
    link(t("ui.openApp"), `/shopping/${current.id}`),
  ]);
  return { text: lines.join("\n"), keyboard };
}

// ------------------------------------------------------------------ tasks

export async function tasksScreen(
  db: Database,
  userId: string,
  family: FamilyDto,
  view: "mine" | "all",
): Promise<Screen> {
  const { tasks } = await getTasks(db, userId, family.id, { view, status: "open" });
  const shown = tasks.slice(0, MAX_TASKS);
  const lines = [bold(view === "mine" ? t("ui.tasksTitleMine") : t("ui.tasksTitleAll"))];
  if (tasks.length === 0) lines.push(t("ui.tasksEmpty"));
  for (const task of shown) lines.push(`• ${escapeHtml(task.title)}${taskDue(task)}`);
  if (tasks.length > shown.length) {
    lines.push(t("ui.tasksMore", { count: tasks.length - shown.length }));
  }

  const action = view === "mine" ? "kd" : "ka";
  const keyboard: InlineKeyboard = shown.map((task) => [
    button(`✓ ${task.title}`, `${action}:${task.id}`),
  ]);
  keyboard.push([
    button(`${view === "mine" ? "● " : ""}${t("ui.tasksMine")}`, "sc:k"),
    button(`${view === "all" ? "● " : ""}${t("ui.tasksAll")}`, "sc:ka"),
  ]);
  keyboard.push([
    button(t("ui.refresh"), view === "mine" ? "sc:k" : "sc:ka"),
    link(t("ui.openPlan"), "/plan"),
  ]);
  return { text: lines.join("\n"), keyboard };
}

// ------------------------------------------------------------------ reminders

export async function remindersScreen(
  db: Database,
  userId: string,
  family: FamilyDto,
): Promise<Screen> {
  const reminders = (await getReminders(db, userId, family.id)).filter(
    (r) => r.status === "ACTIVE",
  );
  const lines = [bold(t("remindersTitle"))];
  if (reminders.length === 0) lines.push(t("ui.remindersEmpty"));
  for (const r of reminders.slice(0, 20)) {
    lines.push(`• ${formatDay(r.date)} ${r.time} — ${escapeHtml(r.title)}`);
  }
  return {
    text: lines.join("\n"),
    keyboard: [[button(t("ui.refresh"), "sc:r"), link(t("ui.openPlan"), "/plan")]],
  };
}

// ------------------------------------------------------------------ family

export function familyScreen(families: FamilyDto[], active: FamilyDto): Screen {
  return {
    text: t("ui.familyChoose"),
    keyboard: [
      ...families.map((family) => [
        button(`${family.id === active.id ? "● " : ""}${family.name}`, `fs:${family.id}`),
      ]),
      [button(t("ui.back"), "sc:t")],
    ],
  };
}

// Today's date in the family's time zone (phrase parsing in the bot).
export function familyToday(family: FamilyDto, now = new Date()): string {
  return localParts(now, family.timezone).date;
}
