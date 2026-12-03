import "server-only";

import { createTranslator } from "use-intl/core";

import { localParts } from "@/lib/calendar";
import { isAppError } from "@/lib/errors/app-error";
import { addDays } from "@/lib/inventory";
import { SCHEDULE_GRACE_MS } from "@/lib/notifications";
import { normalizeDecimal } from "@/lib/shopping";
import { isClosedStatus, todayIn, zonedToUtc } from "@/lib/tasks";
import type { DbExecutor } from "@/server/db/client";
import type { Family, NotificationOutboxRow } from "@/server/db/schema";
import {
  findEventById,
  findReminderById,
  listExceptions,
  updateReminder,
} from "@/server/repositories/calendar.repository";
import { findFamilyForMember, listActiveMembers } from "@/server/repositories/families.repository";
import {
  findNotificationSettings,
  findSnooze,
  listItemsAddedSince,
} from "@/server/repositories/notification-jobs.repository";
import { findTaskById } from "@/server/repositories/tasks.repository";
import { getEvents, resolveOccurrence } from "@/server/services/events.service";
import { getReminders } from "@/server/services/reminders.service";
import { getShoppingList, getShoppingLists } from "@/server/services/shopping.service";
import { getTasks } from "@/server/services/tasks.service";
import { escapeHtml, type InlineKeyboard } from "@/server/telegram/client";

import messages from "../../../messages/ru.json";

// What a notification says on each channel (Phase 12C). The subject is
// reloaded at delivery time: deleted or closed subjects, private records of
// others and recipients who left the family get no notification.

// In quiet hours: "skip" drops the reminder (the next one or the morning
// summary replaces it), "defer" sends to Telegram and Web Push when they end
// (the in-app copy appears at once), "send" ignores them.
export type QuietPolicy = "skip" | "defer" | "send";

export type Content = {
  title: string;
  occursAt: Date | null;
  link: string;
  timeZone: string;
  inApp: boolean;
  quiet: QuietPolicy;
  // Telegram HTML; by default the type, title and time.
  text?: string;
  // Action buttons; «Открыть» is added by the sender.
  keyboard?: InlineKeyboard;
  push?: { title: string; body: string };
};

const t = createTranslator({ locale: "ru", messages });
const bold = (text: string) => `<b>${text}</b>`;

// How long a digest list may get before «…и ещё N».
const DIGEST_MAX_LINES = 8;
const DIGEST_MAX_BUTTONS = 6;
const DIGEST_SOON_DAYS = 7;

export function formatDay(isoDate: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

export function formatClock(instant: Date, timeZone: string): string {
  return localParts(instant, timeZone).time;
}

// Buttons of a task reminder: done, or remind again later.
export function taskReminderKeyboard(taskId: string): InlineKeyboard {
  return [
    [{ text: t("Bot.doneButton"), callback_data: `ndone:${taskId}` }],
    [
      { text: t("Bot.snoozeHourButton"), callback_data: `snh:${taskId}` },
      { text: t("Bot.snoozeTomorrowButton"), callback_data: `snt:${taskId}` },
    ],
  ];
}

function reminderKeyboard(reminderId: string): InlineKeyboard {
  return [
    [{ text: t("Bot.reminderDoneButton"), callback_data: `rdone:${reminderId}` }],
    [
      { text: t("Bot.snoozeHourButton"), callback_data: `rsnh:${reminderId}` },
      { text: t("Bot.snoozeTomorrowButton"), callback_data: `rsnt:${reminderId}` },
    ],
  ];
}

export async function buildContent(
  db: DbExecutor,
  row: NotificationOutboxRow,
  now: Date,
): Promise<Content | null> {
  if (!row.familyId) return null;
  const family = await findFamilyForMember(db, {
    familyId: row.familyId,
    userId: row.recipientUserId,
  });
  if (!family) return null;
  const payload = row.payload;
  const timeZone = family.timezone;

  switch (row.eventType) {
    case "TASK_ASSIGNED":
    case "TASK_DUE_SOON":
    case "TASK_OVERDUE": {
      const task = payload.taskId ? await findTaskById(db, payload.taskId) : null;
      if (!task || task.familyId !== family.id || task.deletedAt) return null;
      if (task.visibility === "PRIVATE" && task.creatorId !== row.recipientUserId) return null;
      if (isClosedStatus(task.status)) return null;
      const time = task.dueTime?.slice(0, 5) ?? null;
      const occursAt = task.dueDate && time ? zonedToUtc(task.dueDate, time, timeZone) : null;
      const link = `/tasks/${task.id}`;
      if (row.eventType === "TASK_ASSIGNED") {
        return {
          title: task.title,
          occursAt,
          link,
          timeZone,
          inApp: true,
          quiet: "defer",
          keyboard: [[{ text: t("Bot.doneButton"), callback_data: `ndone:${task.id}` }]],
        };
      }
      if (!task.remind || !task.dueDate) return null;
      // A worker that was down sends no pile of stale reminders: the next
      // slot comes soon enough.
      if (now.getTime() - row.nextAttemptAt.getTime() > SCHEDULE_GRACE_MS) return null;
      // «Отложить»: nothing about the task before the chosen time.
      const snooze = await findSnooze(db, task.id, row.recipientUserId);
      if (snooze && snooze.until.getTime() > row.nextAttemptAt.getTime()) return null;
      const overdue = row.eventType === "TASK_OVERDUE";
      return {
        title: task.title,
        occursAt: overdue ? null : occursAt,
        link,
        timeZone,
        inApp: true,
        quiet: "skip",
        keyboard: taskReminderKeyboard(task.id),
        ...(overdue
          ? {
              text: [
                bold(t("Notifications.types.TASK_OVERDUE")),
                escapeHtml(task.title),
                t("Bot.overdueSince", {
                  date: `${formatDay(task.dueDate)}${time ? `, ${time}` : ""}`,
                }),
              ].join("\n"),
            }
          : {}),
      };
    }
    case "EVENT_REMINDER": {
      const event = payload.eventId ? await findEventById(db, payload.eventId) : null;
      const date = payload.occurrenceDate;
      if (!event || !date || event.familyId !== family.id) return null;
      if (event.visibility === "PRIVATE" && event.createdBy !== row.recipientUserId) return null;
      const exceptions = await listExceptions(db, [event.id]);
      const occurrence = resolveOccurrence(
        event,
        date,
        exceptions.find((item) => item.occurrenceDate === date),
      );
      if (occurrence.cancelled) return null;
      return {
        title: occurrence.title,
        occursAt: occurrence.timing.allDay ? null : occurrence.timing.startAt,
        link: `/calendar/events/${event.id}?date=${date}`,
        timeZone,
        inApp: true,
        quiet: "defer",
      };
    }
    case "REMINDER": {
      const reminder = payload.reminderId ? await findReminderById(db, payload.reminderId) : null;
      // SENT is accepted too: a retried event re-reads a reminder it already marked.
      if (!reminder || reminder.status === "CANCELLED" || reminder.userId !== row.recipientUserId) {
        return null;
      }
      if (reminder.status === "ACTIVE") {
        await updateReminder(db, {
          reminderId: reminder.id,
          userId: reminder.userId,
          patch: { status: "SENT" },
        });
      }
      return {
        title: reminder.title,
        occursAt: reminder.remindAt,
        link: "/plan",
        timeZone,
        inApp: true,
        quiet: "defer",
        keyboard: reminderKeyboard(reminder.id),
      };
    }
    case "SHOPPING_ADDED":
      return shoppingContent(db, row, family, now);
    case "DAILY_DIGEST":
      return digestContent(db, row.recipientUserId, family, now);
  }
}

// ---------------------------------------------------------------- shopping

const unitLabel = (unit: string) => t(`Shopping.units.${unit}` as "Shopping.units.pcs");

function itemLabel(item: { name: string; quantity: string; unit: string | null }) {
  const quantity = normalizeDecimal(item.quantity);
  if (quantity === "1" && !item.unit) return item.name;
  return `${item.name} ${quantity.replace(".", ",")}${item.unit ? ` ${unitLabel(item.unit)}` : ""}`;
}

async function shoppingContent(
  db: DbExecutor,
  row: NotificationOutboxRow,
  family: Family,
  now: Date,
): Promise<Content | null> {
  const userId = row.recipientUserId;
  const { listId, since, until } = row.payload;
  if (!listId || !since) return null;
  const settings = await findNotificationSettings(db, userId);
  if (settings && !settings.shoppingAlerts) return null;

  let list: Awaited<ReturnType<typeof getShoppingList>>;
  try {
    list = await getShoppingList(db, userId, listId);
  } catch (error) {
    if (isAppError(error)) return null;
    throw error;
  }
  if (list.list.status !== "ACTIVE") return null;

  const items = await listItemsAddedSince(db, {
    familyId: family.id,
    listId,
    since: new Date(since),
    // A message deferred by quiet hours keeps the items it had collected.
    until: until ? new Date(until) : now,
    excludeUserId: userId,
  });
  if (items.length === 0) return null;

  const names = new Map(
    (await listActiveMembers(db, family.id)).map((member) => [
      member.userId,
      member.firstName ?? member.username ?? "",
    ]),
  );
  const byAuthor = new Map<string, string[]>();
  for (const item of items) {
    const labels = byAuthor.get(item.createdBy) ?? [];
    labels.push(itemLabel(item));
    byAuthor.set(item.createdBy, labels);
  }
  const lines = [...byAuthor].map(([author, labels]) => {
    const name = names.get(author);
    const joined = escapeHtml(labels.join(", "));
    return name ? `${escapeHtml(name)}: ${joined}` : joined;
  });
  const total = list.items.filter((item) => item.status === "ACTIVE").length;
  const heading = t("Bot.shoppingAddedTitle", { list: list.list.title });
  const summary = items.map((item) => item.name).join(", ");

  return {
    title: summary.length > 200 ? `${summary.slice(0, 199)}…` : summary,
    occursAt: null,
    link: `/shopping/${listId}`,
    timeZone: family.timezone,
    inApp: true,
    quiet: "defer",
    text: [bold(escapeHtml(heading)), ...lines, t("Bot.shoppingAddedTotal", { count: total })].join(
      "\n",
    ),
    keyboard: [[{ text: t("Bot.showListButton"), callback_data: `list:${listId}` }]],
    push: { title: heading, body: summary },
  };
}

// ---------------------------------------------------------------- digest

function capped(lines: string[]): string[] {
  if (lines.length <= DIGEST_MAX_LINES) return lines;
  return [
    ...lines.slice(0, DIGEST_MAX_LINES),
    t("Bot.shoppingMore", { count: lines.length - DIGEST_MAX_LINES }),
  ];
}

// The morning summary: what needs doing today, the day's events, birthdays
// of the coming week and how much to buy. Nothing important → no message.
async function digestContent(
  db: DbExecutor,
  userId: string,
  family: Family,
  now: Date,
): Promise<Content | null> {
  const today = todayIn(family.timezone, now);
  const [{ tasks }, { occurrences }, reminders, lists] = await Promise.all([
    getTasks(db, userId, family.id, { view: "mine", status: "open" }),
    getEvents(db, userId, family.id, { from: today, to: addDays(today, DIGEST_SOON_DAYS) }),
    getReminders(db, userId, family.id),
    getShoppingLists(db, userId, family.id, "ACTIVE"),
  ]);

  const important = tasks
    .filter((task) => task.due === "OVERDUE" || task.due === "TODAY")
    .sort((a, b) => (a.due === b.due ? 0 : a.due === "OVERDUE" ? -1 : 1));
  const todayEvents = occurrences.filter(
    (event) => event.startDate <= today && event.endDate >= today,
  );
  const soon = occurrences.filter((event) => event.kind === "BIRTHDAY" && event.startDate > today);
  const todayReminders = reminders.filter(
    (reminder) => reminder.status === "ACTIVE" && reminder.date === today,
  );
  const toBuy = lists.reduce((sum, list) => sum + list.activeCount, 0);
  if (
    important.length === 0 &&
    todayEvents.length === 0 &&
    soon.length === 0 &&
    todayReminders.length === 0
  ) {
    return null;
  }

  const lines = [bold(t("Bot.digestTitle", { date: formatDay(today) }))];
  const section = (heading: string, items: string[]) => {
    if (items.length === 0) return;
    lines.push("", bold(heading), ...capped(items));
  };
  section(
    t("Bot.digestImportant"),
    important.map((task) => {
      const when =
        task.due === "OVERDUE"
          ? t("Bot.overdue")
          : `${t("Bot.digestDueToday")}${task.dueTime ? ` ${task.dueTime.slice(0, 5)}` : ""}`;
      return `• ${escapeHtml(task.title)} — ${when}`;
    }),
  );
  section(
    t("Bot.digestEvents"),
    todayEvents.map((event) => {
      const time = event.allDay ? t("Bot.allDay") : (event.startTime ?? "");
      const icon = event.kind === "BIRTHDAY" ? "🎂 " : "";
      const age = event.age !== null ? ` (${t("Bot.digestAge", { age: event.age })})` : "";
      return `• ${time} ${icon}${escapeHtml(event.title)}${age}`;
    }),
  );
  section(
    t("Bot.digestReminders"),
    todayReminders.map((reminder) => `• ${reminder.time} ${escapeHtml(reminder.title)}`),
  );
  section(
    t("Bot.digestSoon"),
    soon.map((event) => {
      const age = event.age !== null ? `, ${t("Bot.digestAge", { age: event.age })}` : "";
      return `• ${formatDay(event.startDate)} — 🎂 ${escapeHtml(event.title)}${age}`;
    }),
  );
  if (toBuy > 0) lines.push("", t("Bot.digestToBuy", { count: toBuy }));

  return {
    title: t("Notifications.types.DAILY_DIGEST"),
    occursAt: null,
    link: "/",
    timeZone: family.timezone,
    // The «Сегодня» screen shows the same; the inbox gets no copy.
    inApp: false,
    quiet: "send",
    text: lines.join("\n"),
    keyboard: important
      .slice(0, DIGEST_MAX_BUTTONS)
      .map((task) => [{ text: `✓ ${task.title}`.slice(0, 60), callback_data: `done:${task.id}` }]),
    push: {
      title: t("Notifications.types.DAILY_DIGEST"),
      body: t("Bot.digestPush", {
        tasks: important.length,
        events: todayEvents.length,
        buy: toBuy,
      }),
    },
  };
}
